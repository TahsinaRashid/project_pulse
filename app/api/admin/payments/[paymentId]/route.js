const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const Payment = require('../../../../../models/Payment');
const ProjectRequest = require('../../../../../models/ProjectRequest');
const Activity = require('../../../../../models/Activity');
const { z } = require('zod');

const actionSchema = z.object({ action: z.literal('Mark Refunded') });

export async function PATCH(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { paymentId } = await params;
    if (!ObjectId.isValid(paymentId)) return jsonResponse({ message: 'Invalid payment ID.' }, 400);
    const parsed = actionSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: 'Choose a valid payment action.' }, 400);

    await connect();
    const payment = await Payment.findById(paymentId).lean();
    if (!payment) return jsonResponse({ message: 'Payment not found.' }, 404);
    if (payment.status !== 'Refund Pending') {
      return jsonResponse({ message: 'Only a pending refund can be marked as refunded.' }, 409);
    }
    const now = new Date();
    const updated = await Payment.updateOne(
      { _id: payment._id, status: 'Refund Pending' },
      { $set: { status: 'Refunded', refundedAt: now, updatedAt: now } }
    );
    if (!updated.matchedCount) return jsonResponse({ message: 'The refund status changed. Refresh and try again.' }, 409);

    const request = payment.request ? await ProjectRequest.findById(payment.request).lean() : null;
    if (request && !request.convertedProject) {
      const requestUpdate = await ProjectRequest.updateOne(
        { _id: request._id, status: 'Paid and Ready to Start' },
        {
          $set: {
            status: 'Refunded',
            adminResponseMessage: 'Your refund has been completed.',
            refundedAt: now,
            updatedAt: now,
          },
        }
      );
      if (requestUpdate.matchedCount) {
        await Activity.create({
          projectRequestId: request._id,
          actorId: user._id,
          type: 'PROJECT_REQUEST_REFUNDED',
          visibility: 'ADMIN',
          description: 'The refund was marked complete by an administrator.',
          createdAt: now,
        });
      }
    }
    return jsonResponse({ message: 'Payment marked as refunded.' }, 200);
  } catch {
    return jsonResponse({ message: 'Unable to update the refund right now.' }, 500);
  }
}
