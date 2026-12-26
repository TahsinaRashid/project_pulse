const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedClientProject } = require('../../../../../../lib/client');
const Project = require('../../../../../../models/Project');
const DeliveryPackage = require('../../../../../../models/DeliveryPackage');
const { decryptDeliverySecret } = require('../../../../../../lib/deliveryEncryption');

const CLIENT_DELIVERY_STATUSES = [
  Project.DELIVERY_STATUS.HANDED_OVER,
  Project.DELIVERY_STATUS.CLIENT_ACCEPTED,
  Project.DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT,
];

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);

    await connect();
    const access = await getAssignedClientProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const project = access.project;
    const deliveryStatus = Project.normalizeDeliveryStatus(project.deliveryStatus);
    if (!CLIENT_DELIVERY_STATUSES.includes(deliveryStatus)) {
      return jsonResponse({ message: 'Delivery details are not available for this project yet.' }, 409);
    }

    const savedDeliveryPackage = project.handedOverDeliveryPackageId
      ? await DeliveryPackage.findById(project.handedOverDeliveryPackageId).lean()
      : await DeliveryPackage.findOne({ projectId: project._id }).sort({ createdAt: -1, _id: -1 }).lean();
    if (!savedDeliveryPackage || savedDeliveryPackage.projectId?.toString() !== project._id.toString()) {
      return jsonResponse({ message: 'The delivery package is not available right now.' }, 409);
    }

    const deliveryPackage = {
      liveUrl: savedDeliveryPackage.liveUrl || '',
      githubUrl: savedDeliveryPackage.githubUrl || '',
      loginUrlOrNote: savedDeliveryPackage.loginUrlOrNote || '',
      handoverMessage: project.handoverMessage || '',
      credentialsStatus: 'unavailable',
    };
    try {
      const adminUsername = decryptDeliverySecret(savedDeliveryPackage.encryptedAdminUsername);
      const adminPassword = decryptDeliverySecret(savedDeliveryPackage.encryptedAdminPassword);
      deliveryPackage.adminUsername = adminUsername;
      deliveryPackage.adminPassword = adminPassword;
      deliveryPackage.credentialsStatus = 'ok';
    } catch {
      deliveryPackage.credentialsStatus = 'unavailable';
    }

    return jsonResponse({ deliveryStatus, deliveryPackage }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[client/project-delivery] Failed to load delivery', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to load delivery details right now.' }, 500);
  }
}
