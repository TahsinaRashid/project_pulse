const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const ProjectRequest = require('../../../../../models/ProjectRequest');
const Activity = require('../../../../../models/Activity');
const Payment = require('../../../../../models/Payment');
const { projectRequestSchema } = require('../../../../../lib/projectRequestValidation');
const { z } = require('zod');
const { expireQuoteIfNeeded, publicProjectRequest } = require('../../../../../lib/projectRequests');

const decisionSchema = z.object({
  action: z.enum(['Decline Quote', 'Ask for price change']),
  message: z.string().trim().max(2000).optional().or(z.literal('')),
});

export async function PUT(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    const parsed = projectRequestSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid request data.' }, 400);

    await connect();
    const current = await ProjectRequest.findById(requestId).lean();
    if (!current) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (current.client?.toString() !== user._id.toString()) return jsonResponse({ message: 'Forbidden' }, 403);
    if (!['Submitted', 'Needs Clarification'].includes(current.status)) return jsonResponse({ message: 'This request can no longer be edited.' }, 409);
    const updated = await ProjectRequest.findByIdAndUpdate(requestId, {
      ...parsed.data,
      expectedDeadline: new Date(`${parsed.data.expectedDeadline}T00:00:00.000Z`),
      updatedAt: new Date(),
    });
    return jsonResponse({ request: publicProjectRequest(updated) }, 200);
  } catch (error) {
    console.error('[client/project-requests] Failed to update request', error);
    return jsonResponse({ message: 'Unable to update the project request right now.' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    await connect();
    const current = await ProjectRequest.findById(requestId).lean();
    if (!current) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (current.client?.toString() !== user._id.toString()) return jsonResponse({ message: 'Forbidden' }, 403);
    if (!['Submitted', 'Needs Clarification'].includes(current.status)) return jsonResponse({ message: 'This request can no longer be cancelled.' }, 409);
    await ProjectRequest.deleteMany({ _id: requestId, client: user._id });
    await Activity.deleteMany({ projectRequestId: requestId });
    return jsonResponse({ message: 'Project request cancelled.' }, 200);
  } catch (error) {
    console.error('[client/project-requests] Failed to cancel request', error);
    return jsonResponse({ message: 'Unable to cancel the project request right now.' }, 500);
  }
}

export async function PATCH(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    const parsed = decisionSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid quote decision.' }, 400);
    if (parsed.data.action === 'Ask for price change' && !parsed.data.message?.trim()) {
      return jsonResponse({ message: 'Tell the team what you would like to change.' }, 400);
    }

    await connect();
    let request = await ProjectRequest.findById(requestId).lean();
    if (!request) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (request.client?.toString() !== user._id.toString()) return jsonResponse({ message: 'Forbidden' }, 403);
    request = await expireQuoteIfNeeded(request);

    const now = new Date();
    const pendingPayment = await Payment.findOne({ request: request._id, status: 'Pending' }).lean();
    if (pendingPayment) {
      return jsonResponse({ message: 'A payment session is still active. Finish or cancel it before changing your quote decision.' }, 409);
    }
    if (parsed.data.action === 'Decline Quote') {
      if (request.status !== 'Quote Sent') return jsonResponse({ message: 'This quote is no longer available to decline.' }, 409);
      request = await ProjectRequest.findByIdAndUpdate(requestId, {
        status: 'Quote Declined',
        clientResponseMessage: parsed.data.message || '',
        quoteDeclinedAt: now,
        updatedAt: now,
      });
      await Activity.create({
        projectRequestId: request._id,
        actorId: user._id,
        type: 'PROJECT_REQUEST_QUOTE_DECLINED',
        visibility: 'ADMIN',
        description: 'The client declined the quote.',
        createdAt: now,
      });
    } else {
      if (!['Quote Sent', 'Quote Expired', 'Quote Declined'].includes(request.status)) {
        return jsonResponse({ message: 'A new quote cannot be requested for this project request right now.' }, 409);
      }
      request = await ProjectRequest.findByIdAndUpdate(requestId, {
        status: 'Under Review',
        clientResponseMessage: parsed.data.message,
        priceChangeRequestedAt: now,
        updatedAt: now,
      });
      await Activity.create({
        projectRequestId: request._id,
        actorId: user._id,
        type: 'PROJECT_REQUEST_PRICE_CHANGE_REQUESTED',
        visibility: 'ADMIN',
        description: 'The client requested a price change.',
        createdAt: now,
      });
    }
    return jsonResponse({ request: publicProjectRequest(request), message: 'Your response was sent to the project team.' }, 200);
  } catch (error) {
    console.error('[client/project-requests] Failed to submit quote decision', error);
    return jsonResponse({ message: 'Unable to submit your response right now.' }, 500);
  }
}