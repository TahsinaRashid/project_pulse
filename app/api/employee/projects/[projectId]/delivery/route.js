const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject, recordActivity } = require('../../../../../../lib/employee');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const ProjectTask = require('../../../../../../models/ProjectTask');
const DeliveryPackage = require('../../../../../../models/DeliveryPackage');
const Project = require('../../../../../../models/Project');
const { getDeliveryEncryptionKey, encryptDeliverySecret } = require('../../../../../../lib/deliveryEncryption');
const { z } = require('zod');

const httpsUrl = z.string().trim().max(2048).url().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Enter a valid HTTPS link.');

const submitSchema = z.object({
  githubUrl: httpsUrl.refine((value) => {
    const url = new URL(value);
    return url.hostname.toLowerCase() === 'github.com' && url.pathname.split('/').filter(Boolean).length >= 2;
  }, 'Enter a valid GitHub repository link.'),
  liveUrl: httpsUrl,
  loginUrlOrNote: z.string().trim().max(1000).optional().default(''),
  adminUsername: z.string().trim().min(1).max(320),
  adminPassword: z.string().min(1).max(1024).refine((value) => value.trim().length > 0, 'Admin password is required.'),
  deliveryNote: z.string().trim().min(1).max(4000),
});

export async function POST(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    let body;
    try { body = await req.json(); } catch { return jsonResponse({ message: 'Request body must be valid JSON.' }, 400); }
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid delivery note.' }, 400);

    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    if (!['In Progress', 'Changes Requested'].includes(access.project.deliveryStatus || 'In Progress')) {
      return jsonResponse({ message: 'This project is not ready for Admin review.' }, 409);
    }
    const { progressPercent } = await ensureProjectPhases(access.project._id);
    const tasks = await ProjectTask.find({ project: access.project._id }).select('status').lean();
    const allTasksDone = tasks.length > 0 && tasks.every((task) => task.status === 'Done');
    if (progressPercent < 100 && !allTasksDone) {
      return jsonResponse({ message: 'Reach 100% SDLC progress or finish all project tasks before submitting.' }, 409);
    }

    const encryptionKey = getDeliveryEncryptionKey();
    const now = new Date();
    const deliveryPackage = await DeliveryPackage.create({
      projectId: access.project._id,
      submittedBy: user._id,
      githubUrl: parsed.data.githubUrl,
      liveUrl: parsed.data.liveUrl,
      loginUrlOrNote: parsed.data.loginUrlOrNote,
      encryptedAdminUsername: encryptDeliverySecret(parsed.data.adminUsername, encryptionKey),
      encryptedAdminPassword: encryptDeliverySecret(parsed.data.adminPassword, encryptionKey),
      deliveryNote: parsed.data.deliveryNote,
      deliveryCycle: Number(access.project.deliveryCycle || 1),
      createdAt: now,
    });
    await Project.findByIdAndUpdate(access.project._id, {
      deliveryStatus: 'Submitted to Admin',
      deliveryNote: parsed.data.deliveryNote,
      deliveryFeedback: '',
      deliverySubmittedBy: user._id,
      deliverySubmittedAt: now,
      currentDeliveryPackageId: deliveryPackage._id,
      updatedAt: now,
    });
    await recordActivity({ projectId: access.project._id, actorId: user._id, type: 'DELIVERY_SUBMITTED_TO_ADMIN', description: 'Project delivery submitted for Admin review.' });
    return jsonResponse({ message: 'Project submitted to Admin for review.' }, 200);
  } catch (error) {
    if (error.code === 'DELIVERY_ENCRYPTION_KEY_INVALID') {
      return jsonResponse({ message: 'Delivery encryption is not configured. Set DELIVERY_ENCRYPTION_KEY to exactly 64 hexadecimal characters.' }, 500);
    }
    console.error('[employee/project-delivery] Failed to submit delivery', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to submit project delivery right now.' }, 500);
  }
}