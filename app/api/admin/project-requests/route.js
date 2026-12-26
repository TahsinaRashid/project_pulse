const { connect } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const ProjectRequest = require('../../../../models/ProjectRequest');
const User = require('../../../../models/User');
const Activity = require('../../../../models/Activity');
const Payment = require('../../../../models/Payment');
const { statuses } = require('../../../../lib/projectRequestValidation');
const { getPaymentCurrency, expireQuotesIfNeeded } = require('../../../../lib/projectRequests');

export async function GET(req) {
  try {
    const { response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const status = new URL(req.url).searchParams.get('status');
    if (status && status !== 'All' && !statuses.includes(status)) return jsonResponse({ message: 'Invalid status filter.' }, 400);
    await connect();
    const storedRequests = await ProjectRequest.find().sort({ createdAt: -1 }).lean();
    const expiredRequests = await expireQuotesIfNeeded(storedRequests);
    const requests = expiredRequests
      .filter((request) => !status || status === 'All' || request.status === status)
      .sort((left, right) => {
        const leftPaid = left.status === 'Paid and Ready to Start' ? 1 : 0;
        const rightPaid = right.status === 'Paid and Ready to Start' ? 1 : 0;
        return rightPaid - leftPaid || new Date(right.createdAt || 0) - new Date(left.createdAt || 0);
      });
    const clientIds = [...new Set(requests.map((request) => request.client?.toString()).filter(Boolean))];
    const clients = clientIds.length ? await User.find({ _id: { $in: clientIds } }).select('_id name email').lean() : [];
    const clientById = new Map(clients.map((client) => [client._id.toString(), client]));
    const requestIds = requests.map((request) => request._id);
    const history = requestIds.length
      ? await Activity.find({ projectRequestId: { $in: requestIds } }).sort({ createdAt: -1 }).lean()
      : [];
    const refundPendingPayments = requestIds.length
      ? await Payment.find({ request: { $in: requestIds }, status: 'Refund Pending' }).select('request').lean()
      : [];
    const refundPendingRequestIds = new Set(refundPendingPayments.map((payment) => payment.request?.toString()));
    const historyByRequest = new Map();
    history.forEach((entry) => {
      const requestId = entry.projectRequestId?.toString();
      if (!requestId) return;
      const entries = historyByRequest.get(requestId) || [];
      entries.push(entry);
      historyByRequest.set(requestId, entries);
    });
    return jsonResponse({ requests: requests.map((request) => ({
      ...request,
      clientInfo: clientById.get(request.client?.toString()) || null,
      adminHistory: historyByRequest.get(request._id.toString()) || [],
      refundPending: refundPendingRequestIds.has(request._id.toString()),
    })), currency: getPaymentCurrency() }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[admin/project-requests] Failed to load requests', error);
    return jsonResponse({ message: 'Unable to load project requests right now.' }, 500);
  }
}