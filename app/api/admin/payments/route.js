const { connect } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const Payment = require('../../../../models/Payment');
const User = require('../../../../models/User');
const ProjectRequest = require('../../../../models/ProjectRequest');
const Project = require('../../../../models/Project');

export async function GET(req) {
  try {
    const { response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    await connect();
    const records = await Payment.find().sort({ createdAt: -1 }).lean();
    const userIds = [...new Set(records.map((payment) => payment.client?.toString()).filter(Boolean))];
    const requestIds = [...new Set(records.map((payment) => payment.request?.toString()).filter(Boolean))];
    const projectIds = [...new Set(records.map((payment) => payment.project?.toString()).filter(Boolean))];
    const [users, requests, projects] = await Promise.all([
      userIds.length ? User.find({ _id: { $in: userIds } }).select('_id name email').lean() : [],
      requestIds.length ? ProjectRequest.find({ _id: { $in: requestIds } }).select('_id title convertedProject').lean() : [],
      projectIds.length ? Project.find({ _id: { $in: projectIds } }).select('_id name').lean() : [],
    ]);
    const usersById = new Map(users.map((item) => [item._id.toString(), item]));
    const requestsById = new Map(requests.map((item) => [item._id.toString(), item]));
    const projectsById = new Map(projects.map((item) => [item._id.toString(), item]));
    const totals = {};
    for (const payment of records) {
      if (!totals[payment.currency]) totals[payment.currency] = { paid: 0, refunded: 0 };
      if (payment.status === 'Paid') totals[payment.currency].paid += Math.round((Number(payment.amount) || 0) * 100);
      if (payment.status === 'Refunded') totals[payment.currency].refunded += Math.round((Number(payment.amount) || 0) * 100);
    }

    return jsonResponse({
      payments: records.map((payment) => {
        const request = requestsById.get(payment.request?.toString());
        const projectId = payment.project?.toString() || request?.convertedProject?.toString();
        const project = projectId ? projectsById.get(projectId) : null;
        const client = usersById.get(payment.client?.toString());
        return {
          id: payment._id.toString(),
          client: client ? { name: client.name, email: client.email } : null,
          requestTitle: request?.title || null,
          projectName: project?.name || null,
          amount: payment.amount,
          currency: payment.currency,
          method: payment.method || null,
          status: payment.status,
          referenceId: payment.tranId,
          date: payment.paidAt || payment.updatedAt || payment.createdAt,
        };
      }),
      totals: Object.entries(totals).map(([currency, value]) => ({ currency, paid: value.paid / 100, refunded: value.refunded / 100 })),
    }, 200, { 'Cache-Control': 'no-store' });
  } catch {
    return jsonResponse({ message: 'Unable to load payment records right now.' }, 500);
  }
}
