const { connect } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const ProjectRequest = require('../../../../models/ProjectRequest');
const User = require('../../../../models/User');
const { statuses } = require('../../../../lib/projectRequestValidation');

export async function GET(req) {
  try {
    const { response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const status = new URL(req.url).searchParams.get('status');
    if (status && status !== 'All' && !statuses.includes(status)) return jsonResponse({ message: 'Invalid status filter.' }, 400);
    await connect();
    const requests = await ProjectRequest.find(status && status !== 'All' ? { status } : {}).sort({ createdAt: -1 }).lean();
    const clientIds = [...new Set(requests.map((request) => request.client?.toString()).filter(Boolean))];
    const clients = clientIds.length ? await User.find({ _id: { $in: clientIds } }).select('_id name email').lean() : [];
    const clientById = new Map(clients.map((client) => [client._id.toString(), client]));
    return jsonResponse({ requests: requests.map((request) => ({
      ...request,
      clientInfo: clientById.get(request.client?.toString()) || null,
    })) }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[admin/project-requests] Failed to load requests', error);
    return jsonResponse({ message: 'Unable to load project requests right now.' }, 500);
  }
}