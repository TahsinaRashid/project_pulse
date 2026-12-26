const { connect } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const ProjectRequest = require('../../../../models/ProjectRequest');
const Activity = require('../../../../models/Activity');
const Payment = require('../../../../models/Payment');
const { projectRequestSchema } = require('../../../../lib/projectRequestValidation');
const { expireQuotesIfNeeded, publicProjectRequest } = require('../../../../lib/projectRequests');

export async function GET(req) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    await connect();
    const storedRequests = await ProjectRequest.find({ client: user._id }).sort({ createdAt: -1 }).lean();
    const requests = await expireQuotesIfNeeded(storedRequests);
    const requestIds = requests.map((request) => request._id);
    const payments = requestIds.length
      ? await Payment.find({ client: user._id, request: { $in: requestIds } }).sort({ createdAt: -1 }).lean()
      : [];
    const paymentsByRequest = new Map();
    payments.forEach((payment) => {
      const requestId = payment.request?.toString();
      if (!requestId) return;
      const items = paymentsByRequest.get(requestId) || [];
      items.push({
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        method: payment.method || null,
        referenceId: payment.tranId,
        createdAt: payment.createdAt,
        paidAt: payment.paidAt,
        refundedAt: payment.refundedAt,
      });
      paymentsByRequest.set(requestId, items);
    });
    return jsonResponse({
      requests: requests.map((request) => ({
        ...publicProjectRequest(request),
        payments: paymentsByRequest.get(request._id.toString()) || [],
      })),
    }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[client/project-requests] Failed to load requests', error);
    return jsonResponse({ message: 'Unable to load project requests right now.' }, 500);
  }
}

export async function POST(req) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const parsed = projectRequestSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid request data.' }, 400);

    await connect();
    const now = new Date();
    const request = await ProjectRequest.create({
      ...parsed.data,
      expectedDeadline: new Date(`${parsed.data.expectedDeadline}T00:00:00.000Z`),
      client: user._id,
      status: 'Submitted',
      adminNotes: '',
      adminResponseMessage: '',
      convertedProject: null,
      createdAt: now,
      updatedAt: now,
    });
    await Activity.create({
      projectRequestId: request._id,
      actorId: user._id,
      type: 'PROJECT_REQUEST_SUBMITTED',
      description: 'A new project request was submitted.',
      createdAt: now,
    });
    return jsonResponse({ request: publicProjectRequest(request) }, 201);
  } catch (error) {
    console.error('[client/project-requests] Failed to create request', error);
    return jsonResponse({ message: 'Unable to submit the project request right now.' }, 500);
  }
}