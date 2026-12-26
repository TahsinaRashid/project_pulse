const { connect, getCollection, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const Project = require('../../../../../../models/Project');
const ProjectFinalReview = require('../../../../../../models/ProjectFinalReview');
const DeliveryPackage = require('../../../../../../models/DeliveryPackage');
const { decryptDeliverySecret } = require('../../../../../../lib/deliveryEncryption');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const { normalizeDeliveryStatus } = require('../../../../../../lib/deliveryStatus');
const { z } = require('zod');

const deliverySchema = z.object({
  action: z.enum(['Request changes', 'Approve and hand over', 'Forward revision to employees']),
  message: z.string().trim().max(4000).optional().default(''),
});

export async function GET(req, { params }) {
  try {
    const { response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    await connect();
    const project = await Project.findById(projectId).lean();
    if (!project) return jsonResponse({ message: 'Project not found.' }, 404);
    const [reviews, savedDeliveryPackage, sdlc] = await Promise.all([
      ProjectFinalReview.find({ projectId: project._id }).sort({ cycle: -1 }).lean(),
      project.currentDeliveryPackageId
        ? DeliveryPackage.findById(project.currentDeliveryPackageId).lean()
        : DeliveryPackage.findOne({ projectId: project._id }).sort({ createdAt: -1, _id: -1 }).lean(),
      ensureProjectPhases(project._id),
    ]);
    const deliveryPackage = savedDeliveryPackage ? {
      githubUrl: savedDeliveryPackage.githubUrl,
      liveUrl: savedDeliveryPackage.liveUrl,
      loginUrlOrNote: savedDeliveryPackage.loginUrlOrNote || '',
      deliveryNote: savedDeliveryPackage.deliveryNote,
      submittedAt: savedDeliveryPackage.createdAt,
    } : null;
    let credentialsStatus = 'unreadable';
    let credentialsMessage = 'Credentials could not be read. Ask the employee to resubmit, or request changes.';
    if (savedDeliveryPackage) {
      try {
        const adminUsername = decryptDeliverySecret(savedDeliveryPackage.encryptedAdminUsername);
        const adminPassword = decryptDeliverySecret(savedDeliveryPackage.encryptedAdminPassword);
        deliveryPackage.adminUsername = adminUsername;
        deliveryPackage.adminPassword = adminPassword;
        credentialsStatus = 'ok';
        credentialsMessage = '';
      } catch (error) {
        const keyProblem = ['KEY_MISSING', 'KEY_INVALID'].includes(error?.code);
        credentialsStatus = keyProblem ? 'key_problem' : 'unreadable';
        credentialsMessage = keyProblem
          ? 'The server encryption key is missing or invalid. Check DELIVERY_ENCRYPTION_KEY in the environment settings.'
          : 'Credentials could not be read. Ask the employee to resubmit, or request changes.';
        if (process.env.NODE_ENV === 'development') {
          const errorCode = error?.cause?.code || error?.code || error?.name || 'UNKNOWN';
          const errorMessage = error?.cause?.message || error?.message || 'Unknown decryption error';
          console.error(`[admin/project-delivery][${errorCode}] Credential decryption failed: ${errorMessage}`);
        }
      }
    }
    return jsonResponse({ project: {
      _id: project._id,
      name: project.name,
      deliveryStatus: normalizeDeliveryStatus(project.deliveryStatus),
      deliveryNote: deliveryPackage?.deliveryNote || project.deliveryNote || '',
      deliveryFeedback: project.deliveryFeedback || '',
      handoverMessage: project.handoverMessage || '',
      deliverySubmittedAt: project.deliverySubmittedAt || null,
      progressPercent: sdlc.progressPercent,
      phases: sdlc.phases,
      clientRevisionReason: project.clientRevisionReason || '',
    }, deliveryPackage, credentialsStatus, credentialsMessage, reviews }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[admin/project-delivery] Failed to load delivery', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to load project delivery right now.' }, 500);
  }
}

export async function PATCH(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    let body;
    try { body = await req.json(); } catch { return jsonResponse({ message: 'Request body must be valid JSON.' }, 400); }
    const parsed = deliverySchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid delivery action.' }, 400);
    const { action, message } = parsed.data;
    if (action !== 'Forward revision to employees' && !message?.trim()) return jsonResponse({ message: 'A message is required for this delivery action.' }, 400);

    await connect();
    const project = await Project.findById(projectId).lean();
    if (!project) return jsonResponse({ message: 'Project not found.' }, 404);
    const currentStatus = project.deliveryStatus || Project.DELIVERY_STATUS.IN_PROGRESS;
    const now = new Date();
    let update;
    let eventType;
    let description;
    if (action === 'Request changes') {
      if (currentStatus !== Project.DELIVERY_STATUS.SUBMITTED_TO_ADMIN) return jsonResponse({ message: 'Only submitted deliveries can be sent back for changes.' }, 409);
      update = { deliveryStatus: Project.DELIVERY_STATUS.CHANGES_REQUESTED, deliveryFeedback: message, updatedAt: now };
      eventType = 'DELIVERY_CHANGES_REQUESTED';
      description = 'Admin requested delivery changes.';
    } else if (action === 'Approve and hand over') {
      if (currentStatus !== Project.DELIVERY_STATUS.SUBMITTED_TO_ADMIN) return jsonResponse({ message: 'Only submitted deliveries can be approved.' }, 409);
      const deliveryPackage = project.currentDeliveryPackageId
        ? await DeliveryPackage.findById(project.currentDeliveryPackageId).lean()
        : await DeliveryPackage.findOne({ projectId: project._id }).sort({ createdAt: -1, _id: -1 }).lean();
      if (!deliveryPackage) return jsonResponse({ message: 'A delivery package is required before handover.' }, 409);
      update = {
        deliveryStatus: Project.DELIVERY_STATUS.HANDED_OVER,
        handoverMessage: message,
        handedOverAt: now,
        handedOverDeliveryPackageId: deliveryPackage._id,
        updatedAt: now,
      };
      eventType = 'DELIVERY_HANDED_OVER';
      description = 'Project handed over to the client.';
    } else {
      if (currentStatus !== Project.DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT) return jsonResponse({ message: 'This project has no client revision request to forward.' }, 409);
      update = {
        deliveryStatus: Project.DELIVERY_STATUS.CHANGES_REQUESTED,
        deliveryFeedback: message.trim() || project.clientRevisionReason || 'Please review the client’s requested revision.',
        deliveryCycle: Number(project.deliveryCycle || 1) + 1,
        updatedAt: now,
      };
      eventType = 'DELIVERY_CHANGES_REQUESTED';
      description = 'Admin forwarded the client revision request to employees.';
    }
    const [{ client }, projectCollection, activityCollection] = await Promise.all([
      connect(),
      getCollection('projects'),
      getCollection('activities'),
    ]);
    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        const changedProject = await projectCollection.findOneAndUpdate(
          { _id: project._id, deliveryStatus: currentStatus },
          { $set: update },
          { returnDocument: 'after', session }
        );
        const updatedProject = changedProject && Object.prototype.hasOwnProperty.call(changedProject, 'value')
          ? changedProject.value
          : changedProject;
        if (!updatedProject) {
          const error = new Error('Delivery status changed before this action.');
          error.code = 'DELIVERY_STATUS_CHANGED';
          throw error;
        }
        await activityCollection.insertOne({ projectId: project._id, actorId: user._id, type: eventType, description, createdAt: now }, { session });
      });
    } finally {
      await session.endSession();
    }
    return jsonResponse({ message: action === 'Approve and hand over' ? 'Project approved and handed over to the client.' : action === 'Request changes' ? 'Changes requested from the project team.' : 'Client revision forwarded to the project team.' }, 200);
  } catch (error) {
    if (error.code === 'DELIVERY_STATUS_CHANGED') return jsonResponse({ message: 'Delivery status changed before this action. Refresh and try again.' }, 409);
    console.error('[admin/project-delivery] Failed to update delivery', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to update project delivery right now.' }, 500);
  }
}