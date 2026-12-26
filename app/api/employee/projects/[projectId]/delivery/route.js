const { connect, getCollection, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject, sameMongoId } = require('../../../../../../lib/employee');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const { getDeliveryReadiness } = require('../../../../../../lib/deliveryReadiness');
const { DELIVERY_STATUS } = require('../../../../../../lib/deliveryStatus');
const DeliveryPackage = require('../../../../../../models/DeliveryPackage');
const { getDeliveryEncryptionKey, encryptDeliverySecret, decryptDeliverySecret } = require('../../../../../../lib/deliveryEncryption');
const { logEmployeeProjectError } = require('../../../../../../lib/employeeProjectErrors');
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

const requiredFieldMessages = {
  githubUrl: 'A GitHub repository link is required.',
  liveUrl: 'A live website link is required.',
  adminUsername: 'Admin email or username is required.',
  adminPassword: 'Admin password is required.',
  deliveryNote: 'A delivery note is required.',
};
const deliveryFields = new Set([
  ...Object.keys(requiredFieldMessages),
  'loginUrlOrNote',
]);

function getDeliveryFieldErrors(issues) {
  const fieldErrors = {};
  for (const issue of issues) {
    const field = issue.path?.[0];
    if (typeof field !== 'string' || !deliveryFields.has(field)) continue;
    const missing = issue.code === 'invalid_type' && (issue.received === 'undefined' || issue.input === undefined);
    const message = missing || issue.message === 'Required'
      ? requiredFieldMessages[field] || 'Enter a login link or note under 1,000 characters.'
      : issue.message;
    fieldErrors[field] ||= [];
    if (!fieldErrors[field].includes(message)) fieldErrors[field].push(message);
  }
  return fieldErrors;
}

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const deliveryPackage = await DeliveryPackage.findOne({ projectId: access.project._id }).sort({ createdAt: -1 }).lean();
    if (!deliveryPackage || !sameMongoId(deliveryPackage.submittedBy, user._id)) {
      return jsonResponse({ deliveryPackage: null }, 200, { 'Cache-Control': 'no-store' });
    }

    const packageData = {
      _id: deliveryPackage._id,
      githubUrl: deliveryPackage.githubUrl,
      liveUrl: deliveryPackage.liveUrl,
      loginUrlOrNote: deliveryPackage.loginUrlOrNote || '',
      adminUsername: '',
      deliveryNote: deliveryPackage.deliveryNote,
      createdAt: deliveryPackage.createdAt,
      credentialsStatus: 'ok',
    };
    try {
      packageData.adminUsername = decryptDeliverySecret(deliveryPackage.encryptedAdminUsername);
    } catch (error) {
      packageData.credentialsStatus = ['KEY_MISSING', 'KEY_INVALID'].includes(error?.code)
        ? 'key_problem'
        : 'unreadable';
      const code = packageData.credentialsStatus === 'key_problem' ? 'EPR-DELIVERY-KEY' : 'EPR-DELIVERY-DECRYPT';
      logEmployeeProjectError(code, error);
    }
    return jsonResponse({ deliveryPackage: packageData }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-DELIVERY';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load your submitted delivery package.', code }, 500);
  }
}

export async function POST(req, { params }) {
  let submittedCredentials = [];
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    let body;
    try { body = await req.json(); } catch { return jsonResponse({ message: 'Request body must be valid JSON.' }, 400); }
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({
        message: 'Please correct the highlighted fields.',
        fieldErrors: getDeliveryFieldErrors(parsed.error.issues),
      }, 400);
    }
    submittedCredentials = [parsed.data.adminUsername, parsed.data.adminPassword];

    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    if (![DELIVERY_STATUS.IN_PROGRESS, DELIVERY_STATUS.CHANGES_REQUESTED].includes(access.project.deliveryStatus || DELIVERY_STATUS.IN_PROGRESS)) {
      return jsonResponse({ message: 'This project cannot be submitted from its current delivery status.' }, 409);
    }
    await ensureProjectPhases(access.project._id);
    const readiness = await getDeliveryReadiness(access.project, user._id);
    if (!readiness.ready) {
      return jsonResponse({ message: readiness.reasons.join(' '), ...readiness }, 400);
    }

    const encryptionKey = getDeliveryEncryptionKey();
    const encryptedAdminUsername = encryptDeliverySecret(parsed.data.adminUsername, encryptionKey);
    const encryptedAdminPassword = encryptDeliverySecret(parsed.data.adminPassword, encryptionKey);
    if (
      decryptDeliverySecret(encryptedAdminUsername, encryptionKey) !== parsed.data.adminUsername
      || decryptDeliverySecret(encryptedAdminPassword, encryptionKey) !== parsed.data.adminPassword
    ) {
      const error = new Error('Encrypted delivery credentials failed round-trip validation.');
      error.code = 'DECRYPT_FAILED';
      throw error;
    }
    const now = new Date();
    const deliveryPackage = {
      projectId: access.project._id,
      submittedBy: user._id,
      githubUrl: parsed.data.githubUrl,
      liveUrl: parsed.data.liveUrl,
      loginUrlOrNote: parsed.data.loginUrlOrNote,
      encryptedAdminUsername,
      encryptedAdminPassword,
      deliveryNote: parsed.data.deliveryNote,
      deliveryCycle: Number(access.project.deliveryCycle || 1),
      createdAt: now,
    };

    const [{ client }, packageCollection, projectCollection, activityCollection] = await Promise.all([
      connect(),
      getCollection('deliveryPackages'),
      getCollection('projects'),
      getCollection('activities'),
    ]);
    const session = client.startSession();
    let createdPackageId;
    try {
      await session.withTransaction(async () => {
        const insertedPackage = await packageCollection.insertOne(deliveryPackage, { session });
        createdPackageId = insertedPackage.insertedId;
        const updatedResult = await projectCollection.findOneAndUpdate(
          { _id: access.project._id, deliveryStatus: { $in: [DELIVERY_STATUS.IN_PROGRESS, DELIVERY_STATUS.CHANGES_REQUESTED, null] } },
          {
            $set: {
              deliveryStatus: DELIVERY_STATUS.SUBMITTED_TO_ADMIN,
              deliveryNote: parsed.data.deliveryNote,
              deliveryFeedback: '',
              deliverySubmittedBy: user._id,
              deliverySubmittedAt: now,
              currentDeliveryPackageId: createdPackageId,
              updatedAt: now,
            },
          },
          { returnDocument: 'after', session }
        );
        const updatedProject = updatedResult && Object.prototype.hasOwnProperty.call(updatedResult, 'value')
          ? updatedResult.value
          : updatedResult;
        if (!updatedProject) {
          const error = new Error('Project delivery status changed before submission.');
          error.code = 'DELIVERY_STATUS_CHANGED';
          throw error;
        }
        await activityCollection.insertOne({
          projectId: access.project._id,
          actorId: user._id,
          type: 'DELIVERY_SUBMITTED_TO_ADMIN',
          description: 'Project delivery submitted for Admin review.',
          createdAt: now,
        }, { session });
      });
    } finally {
      await session.endSession();
    }

    return jsonResponse({ message: 'Project submitted to Admin for review.' }, 200);
  } catch (error) {
    if (['KEY_MISSING', 'KEY_INVALID'].includes(error?.code)) {
      logEmployeeProjectError('EPR-DELIVERY-KEY', error, submittedCredentials);
      return jsonResponse({ message: 'Delivery encryption is not configured. Set DELIVERY_ENCRYPTION_KEY to exactly 64 hexadecimal characters.' }, 500);
    }
    if (error.code === 'DELIVERY_STATUS_CHANGED') {
      return jsonResponse({ message: 'The delivery status changed. Refresh the project and try again.' }, 409);
    }
    const code = 'EPR-DELIVERY-SUBMIT';
    logEmployeeProjectError(code, error, submittedCredentials);
    return jsonResponse({ message: 'Unable to submit project delivery right now.', code }, 500);
  }
}
