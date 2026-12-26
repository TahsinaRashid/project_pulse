const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const Project = require('../../../../../../models/Project');
const ProjectFinalReview = require('../../../../../../models/ProjectFinalReview');
const DeliveryPackage = require('../../../../../../models/DeliveryPackage');
const Activity = require('../../../../../../models/Activity');
const { getDeliveryEncryptionKey, decryptDeliverySecret } = require('../../../../../../lib/deliveryEncryption');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const { z } = require('zod');

const deliverySchema = z.object({
  action: z.enum(['Request changes', 'Approve and hand over', 'Reopen after client revision']),
  message: z.string().trim().max(4000).optional().or(z.literal('')),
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
    const encryptionKey = savedDeliveryPackage ? getDeliveryEncryptionKey() : null;
    const deliveryPackage = savedDeliveryPackage ? {
      githubUrl: savedDeliveryPackage.githubUrl,
      liveUrl: savedDeliveryPackage.liveUrl,
      loginUrlOrNote: savedDeliveryPackage.loginUrlOrNote || '',
      adminUsername: decryptDeliverySecret(savedDeliveryPackage.encryptedAdminUsername, encryptionKey),
      adminPassword: decryptDeliverySecret(savedDeliveryPackage.encryptedAdminPassword, encryptionKey),
      deliveryNote: savedDeliveryPackage.deliveryNote,
      submittedAt: savedDeliveryPackage.createdAt,
    } : null;
    return jsonResponse({ project: {
      _id: project._id,
      name: project.name,
      deliveryStatus: project.deliveryStatus || 'In Progress',
      deliveryNote: deliveryPackage?.deliveryNote || project.deliveryNote || '',
      deliveryFeedback: project.deliveryFeedback || '',
      handoverMessage: project.handoverMessage || '',
      deliverySubmittedAt: project.deliverySubmittedAt || null,
      progressPercent: sdlc.progressPercent,
    }, deliveryPackage, reviews }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    if (error.code === 'DELIVERY_ENCRYPTION_KEY_INVALID') {
      return jsonResponse({ message: 'Delivery encryption is not configured. Set DELIVERY_ENCRYPTION_KEY to exactly 64 hexadecimal characters.' }, 500);
    }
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
    if (action !== 'Reopen after client revision' && !message?.trim()) return jsonResponse({ message: 'A message is required for this delivery action.' }, 400);

    await connect();
    const project = await Project.findById(projectId).lean();
    if (!project) return jsonResponse({ message: 'Project not found.' }, 404);
    const currentStatus = project.deliveryStatus || 'In Progress';
    const now = new Date();
    let update;
    let eventType;
    let description;
    if (action === 'Request changes') {
      if (currentStatus !== 'Submitted to Admin') return jsonResponse({ message: 'Only submitted deliveries can be sent back for changes.' }, 409);
      update = { deliveryStatus: 'Changes Requested', deliveryFeedback: message, updatedAt: now };
      eventType = 'DELIVERY_CHANGES_REQUESTED';
      description = 'Admin requested delivery changes.';
    } else if (action === 'Approve and hand over') {
      if (currentStatus !== 'Submitted to Admin') return jsonResponse({ message: 'Only submitted deliveries can be approved.' }, 409);
      update = { deliveryStatus: 'Approved and Handed Over', handoverMessage: message, handedOverAt: now, updatedAt: now };
      if (project.currentDeliveryPackageId) {
        update.handedOverDeliveryPackageId = project.currentDeliveryPackageId;
      }
      eventType = 'PROJECT_HANDED_OVER_TO_CLIENT';
      description = 'Project approved and handed over to the client.';
    } else {
      if (currentStatus !== 'Revision Requested by Client') return jsonResponse({ message: 'This project has no client revision request to reopen.' }, 409);
      update = { deliveryStatus: 'In Progress', deliveryCycle: Number(project.deliveryCycle || 1) + 1, updatedAt: now };
      eventType = 'PROJECT_REOPENED_FOR_REVISION';
      description = 'Project reopened for client-requested revisions.';
    }
    await Project.findByIdAndUpdate(projectId, update);
    await Activity.create({ projectId: project._id, actorId: user._id, type: eventType, description, createdAt: now });
    return jsonResponse({ message: action === 'Approve and hand over' ? 'Project approved and handed over to the client.' : action === 'Request changes' ? 'Changes requested from the project team.' : 'Project reopened for revision.' }, 200);
  } catch (error) {
    console.error('[admin/project-delivery] Failed to update delivery', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to update project delivery right now.' }, 500);
  }
}