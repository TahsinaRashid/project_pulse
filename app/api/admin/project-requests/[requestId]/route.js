const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const ProjectRequest = require('../../../../../models/ProjectRequest');
const Project = require('../../../../../models/Project');
const User = require('../../../../../models/User');
const Activity = require('../../../../../models/Activity');
const Payment = require('../../../../../models/Payment');
const { z } = require('zod');
const { isValidDate, quoteSchema } = require('../../../../../lib/projectRequestValidation');
const { getPaymentCurrency, getQuoteValidityEnd, expireQuoteIfNeeded } = require('../../../../../lib/projectRequests');
const { ensureProjectPhases } = require('../../../../../lib/projectSdlc');
const { createRefundTransactionId, submitGatewayRefund } = require('../../../../../lib/paymentProcessing');
const { DELIVERY_STATUS } = require('../../../../../lib/deliveryStatus');

const optionalDate = z.string().optional().refine((value) => value === undefined || isValidDate(value), 'Date must be a valid YYYY-MM-DD value.');
const actionSchema = z.object({
  action: z.enum(['Under Review', 'Needs Clarification', 'Rejected', 'Send Quote', 'Edit Quote', 'Withdraw Quote', 'Accepted', 'Cancel and refund']).optional(),
  responseMessage: z.string().trim().max(2000).optional().or(z.literal('')),
  adminNotes: z.string().trim().max(4000).optional(),
  quote: quoteSchema.optional(),
  employeeIds: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).max(100).optional(),
  startDate: optionalDate,
  endDate: optionalDate,
});

export async function PATCH(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    const parsed = actionSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid action.' }, 400);
    const data = parsed.data;
    if (!data.action && data.adminNotes === undefined) return jsonResponse({ message: 'Choose an action or provide internal notes.' }, 400);
    if (data.action === 'Needs Clarification' && !data.responseMessage?.trim()) return jsonResponse({ message: 'A clarification message is required.' }, 400);
    if (data.action === 'Rejected' && !data.responseMessage?.trim()) return jsonResponse({ message: 'A rejection reason is required.' }, 400);
    if (data.action === 'Accepted' && !data.startDate) return jsonResponse({ message: 'Choose a project start date.' }, 400);
    if (['Send Quote', 'Edit Quote'].includes(data.action) && !data.quote) return jsonResponse({ message: 'Complete the quote details.' }, 400);
    if (data.startDate && data.endDate && data.endDate < data.startDate) return jsonResponse({ message: 'The project end date must be on or after its start date.' }, 400);

    await connect();
    let request = await ProjectRequest.findById(requestId).lean();
    if (!request) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (!data.action) {
      await ProjectRequest.findByIdAndUpdate(requestId, { adminNotes: data.adminNotes, updatedAt: new Date() });
      return jsonResponse({ message: 'Internal notes saved.' }, 200);
    }

    request = await expireQuoteIfNeeded(request);
    const now = new Date();
    if (['Send Quote', 'Edit Quote', 'Withdraw Quote', 'Rejected', 'Under Review'].includes(data.action)
      && await Payment.findOne({ request: request._id, status: 'Pending' }).lean()) {
      return jsonResponse({ message: 'A payment session is active. Wait for the client to finish or cancel it before changing this request.' }, 409);
    }
    const appendHistory = async (type, description) => Activity.create({
      projectRequestId: request._id,
      actorId: user._id,
      type,
      visibility: 'ADMIN',
      description,
      createdAt: now,
    });

    if (['Accepted', 'Rejected', 'Refunded'].includes(request.status)) {
      return jsonResponse({ message: 'This request has already been resolved.' }, 409);
    }

    if (['Send Quote', 'Edit Quote'].includes(data.action)) {
      const allowedStatuses = ['Submitted', 'Under Review', 'Needs Clarification', 'Quote Declined', 'Quote Expired'];
      if (data.action === 'Send Quote' && !allowedStatuses.includes(request.status)) {
        return jsonResponse({ message: 'A quote cannot be sent for this request in its current status.' }, 409);
      }
      if (data.action === 'Edit Quote' && request.status !== 'Quote Sent') {
        return jsonResponse({ message: 'A quote can only be edited while it is active.' }, 409);
      }
      const currency = getPaymentCurrency();
      if (!/^[A-Z]{3}$/.test(currency)) return jsonResponse({ message: 'PAYMENT_CURRENCY must be a three-letter currency code.' }, 500);
      const validityDate = data.quote.validityDate
        ? getQuoteValidityEnd(data.quote.validityDate)
        : getQuoteValidityEnd(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
      const quote = {
        minPrice: data.quote.minPrice,
        maxPrice: data.quote.maxPrice,
        finalPrice: data.quote.finalPrice,
        currency,
        ...(data.quote.deliveryDays ? { deliveryDays: data.quote.deliveryDays } : {}),
        ...(data.quote.expectedEndDate ? { expectedEndDate: new Date(`${data.quote.expectedEndDate}T00:00:00.000Z`) } : {}),
        message: data.quote.message,
        validityDate,
        sentAt: now,
        sentBy: user._id,
      };
      await ProjectRequest.findByIdAndUpdate(requestId, {
        status: 'Quote Sent',
        quote,
        quoteWithdrawnAt: null,
        quoteExpiredAt: null,
        adminResponseMessage: '',
        adminNotes: data.adminNotes ?? request.adminNotes ?? '',
        updatedAt: now,
      });
      await appendHistory(
        data.action === 'Edit Quote' ? 'PROJECT_REQUEST_QUOTE_EDITED' : 'PROJECT_REQUEST_QUOTE_SENT',
        data.action === 'Edit Quote' ? 'The quote was edited.' : 'A quote was sent to the client.'
      );
      return jsonResponse({ message: data.action === 'Edit Quote' ? 'Quote updated.' : 'Quote sent to the client.' }, 200);
    }

    if (data.action === 'Withdraw Quote') {
      if (request.status !== 'Quote Sent') return jsonResponse({ message: 'Only an active quote can be withdrawn.' }, 409);
      await ProjectRequest.findByIdAndUpdate(requestId, {
        status: 'Under Review',
        quoteWithdrawnAt: now,
        adminResponseMessage: data.responseMessage || 'The team withdrew this quote and will follow up with an update.',
        adminNotes: data.adminNotes ?? request.adminNotes ?? '',
        updatedAt: now,
      });
      await appendHistory('PROJECT_REQUEST_QUOTE_WITHDRAWN', 'The quote was withdrawn.');
      return jsonResponse({ message: 'Quote withdrawn.' }, 200);
    }

    if (data.action === 'Cancel and refund') {
      if (request.status !== 'Paid and Ready to Start' || request.convertedProject) {
        return jsonResponse({ message: 'Only a paid request that has not started work can be cancelled and refunded.' }, 409);
      }
      const payment = await Payment.findOne({ request: request._id, status: 'Paid' }).sort({ paidAt: -1 }).lean();
      if (!payment) return jsonResponse({ message: 'The validated payment record could not be found.' }, 409);
      const refundTranId = createRefundTransactionId();
      const pending = await Payment.updateOne(
        { _id: payment._id, status: 'Paid' },
        { $set: { status: 'Refund Pending', refundTranId, updatedAt: now } }
      );
      if (!pending.matchedCount) return jsonResponse({ message: 'The payment status changed. Refresh and try again.' }, 409);

      const refundCompleted = await submitGatewayRefund({ ...payment, refundTranId });
      if (refundCompleted) {
        const refundUpdate = await Payment.updateOne(
          { _id: payment._id, status: 'Refund Pending' },
          { $set: { status: 'Refunded', refundedAt: new Date(), updatedAt: new Date() } }
        );
        if (!refundUpdate.matchedCount) {
          return jsonResponse({ message: 'The refund was submitted, but its status could not be finalized. Check Payments and the merchant panel.' }, 409);
        }
        await ProjectRequest.findByIdAndUpdate(requestId, {
          status: 'Refunded',
          adminResponseMessage: 'Your refund has been completed.',
          adminNotes: data.adminNotes ?? request.adminNotes ?? '',
          refundedAt: new Date(),
          updatedAt: new Date(),
        });
        await appendHistory('PROJECT_REQUEST_REFUNDED', 'The refund was confirmed by SSLCommerz.');
        return jsonResponse({ message: 'Refund completed and the request was marked as refunded.' }, 200);
      }

      await ProjectRequest.findByIdAndUpdate(requestId, {
        adminResponseMessage: 'Your refund is pending completion by the payment provider.',
        adminNotes: data.adminNotes ?? request.adminNotes ?? '',
        updatedAt: now,
      });
      await appendHistory('PROJECT_REQUEST_REFUND_PENDING', 'The refund is pending completion from the SSLCommerz merchant panel.');
      return jsonResponse({
        message: 'Refund pending. Finish or confirm it from the SSLCommerz merchant panel, then mark it refunded in Payments.',
      }, 200);
    }

    if (data.action === 'Accepted' && request.status !== 'Paid and Ready to Start') {
      return jsonResponse({ message: 'A request can be converted to a project after payment is complete.' }, 409);
    }
    if (data.action === 'Accepted' && !await Payment.findOne({ request: request._id, status: 'Paid' }).lean()) {
      return jsonResponse({ message: 'A validated payment record is required before creating a project.' }, 409);
    }
    if (data.action === 'Accepted' && request.convertedProject) {
      return jsonResponse({ message: 'This request has already been converted to a project.' }, 409);
    }

    const employeeIds = data.employeeIds || [];
    if (data.action === 'Accepted') {
      const uniqueIds = [...new Set(employeeIds)];
      if (uniqueIds.length !== employeeIds.length) return jsonResponse({ message: 'Remove duplicate employee assignments.' }, 400);
      const employees = uniqueIds.length ? await User.find({ _id: { $in: uniqueIds }, role: 'EMPLOYEE' }).select('_id').lean() : [];
      if (employees.length !== uniqueIds.length) return jsonResponse({ message: 'All assigned employees must be valid team members.' }, 400);
      const client = await User.findById(request.client).lean();
      if (!client || !['CLIENT', 'Client'].includes(client.role)) return jsonResponse({ message: 'The request client is no longer available.' }, 400);
      const expectedDeadline = request.expectedDeadline ? new Date(request.expectedDeadline) : null;
      const defaultEndDate = expectedDeadline && !Number.isNaN(expectedDeadline.getTime())
        ? expectedDeadline.toISOString().slice(0, 10)
        : data.startDate;

      const project = await Project.create({
        name: request.title,
        description: request.description,
        clientId: request.client,
        employeeIds: uniqueIds,
        startDate: new Date(`${data.startDate}T00:00:00.000Z`),
        endDate: new Date(`${data.endDate || defaultEndDate}T00:00:00.000Z`),
        status: 'ON_TRACK',
        deliveryStatus: DELIVERY_STATUS.IN_PROGRESS,
        deliveryCycle: 1,
        deliveryNote: '',
        deliveryFeedback: '',
        handoverMessage: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await ensureProjectPhases(project._id, user._id);
      const now = new Date();
      await ProjectRequest.findByIdAndUpdate(requestId, {
        status: 'Accepted',
        adminNotes: data.adminNotes ?? request.adminNotes ?? '',
        adminResponseMessage: data.responseMessage || 'Your project request has been accepted and is ready to start.',
        convertedProject: project._id,
        updatedAt: now,
      });
      await Payment.updateMany(
        { request: request._id },
        { $set: { project: project._id, updatedAt: now } }
      );
      await Activity.updateMany(
        { projectRequestId: request._id, visibility: { $ne: 'ADMIN' } },
        { $set: { projectId: project._id } }
      );
      await Activity.create({
        projectRequestId: request._id,
        actorId: request.client,
        type: 'PROJECT_REQUEST_QUOTE_ACCEPTED',
        visibility: 'ADMIN',
        description: 'The client accepted the quote through payment.',
        createdAt: now,
      });
      await Activity.create({
        projectId: project._id,
        projectRequestId: request._id,
        actorId: user._id,
        type: 'PROJECT_REQUEST_STATUS_CHANGED',
        description: `Project request status changed from ${request.status} to Accepted.`,
        createdAt: now,
      });
      await Activity.create({
        projectId: project._id,
        projectRequestId: request._id,
        actorId: user._id,
        type: 'PROJECT_REQUEST_ACCEPTED',
        description: `Project request accepted and converted to ${project.name}.`,
        createdAt: now,
      });
      return jsonResponse({ message: 'Request accepted and project created.', projectId: project._id.toString() }, 200);
    }

    const allowedActions = {
      'Under Review': ['Submitted', 'Needs Clarification', 'Quote Declined', 'Quote Expired'],
      'Needs Clarification': ['Submitted', 'Under Review'],
      Rejected: ['Submitted', 'Under Review', 'Needs Clarification', 'Quote Sent', 'Quote Declined', 'Quote Expired'],
    };
    if (!allowedActions[data.action]?.includes(request.status)) {
      return jsonResponse({ message: 'This action is not available for the request in its current status.' }, 409);
    }
    const nextStatus = data.action;
    await ProjectRequest.findByIdAndUpdate(requestId, {
      status: nextStatus,
      adminNotes: data.adminNotes ?? request.adminNotes ?? '',
      adminResponseMessage: data.responseMessage ?? request.adminResponseMessage ?? '',
      updatedAt: now,
    });
    await Activity.create({
      projectRequestId: request._id,
      actorId: user._id,
      type: 'PROJECT_REQUEST_STATUS_CHANGED',
      description: `Project request status changed from ${request.status} to ${nextStatus}.`,
      createdAt: now,
    });
    return jsonResponse({ message: 'Project request updated.' }, 200);
  } catch (error) {
    console.error('[admin/project-requests] Failed to update request', error);
    return jsonResponse({ message: 'Unable to update the project request right now.' }, 500);
  }
}