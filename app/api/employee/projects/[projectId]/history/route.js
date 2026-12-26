const { connect, getCollection, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject } = require('../../../../../../lib/employee');
const User = require('../../../../../../models/User');
const { logEmployeeProjectError } = require('../../../../../../lib/employeeProjectErrors');

const safeDeliveryDescriptions = {
  DELIVERY_SUBMITTED_TO_ADMIN: 'Project delivery submitted for Admin review.',
  DELIVERY_CHANGES_REQUESTED: 'Changes were requested for the project delivery.',
  DELIVERY_HANDED_OVER: 'Project handed over to the client.',
};
const safeClientDescriptions = {
  CLIENT_FINAL_REVIEW_SUBMITTED: 'Client submitted a final review.',
  CLIENT_ACCEPTED: 'Client accepted the project.',
  CLIENT_REVISION_REQUESTED: 'Client requested a project revision.',
};

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);

    const collection = await getCollection('activities');
    const projectIds = [access.project._id, access.project._id.toString()];
    const activities = await collection.find({ projectId: { $in: projectIds } }).sort({ createdAt: -1 }).limit(100).toArray();
    const actorIds = activities.map((item) => item.actorId).filter(Boolean);
    const actors = actorIds.length ? await User.find({ _id: { $in: actorIds } }).select('name fullName role').lean() : [];
    const actorsById = new Map(actors.map((actor) => [actor._id.toString(), actor]));
    const timeline = activities.map((item) => {
      const actor = item.actorId ? actorsById.get(item.actorId.toString()) : null;
      return {
        id: item._id.toString(),
        type: item.type || 'PROJECT_ACTIVITY',
        description: item.type?.startsWith('DELIVERY')
          ? safeDeliveryDescriptions[item.type] || 'Project delivery status updated.'
          : safeClientDescriptions[item.type] || item.description || 'Project activity recorded.',
        actorName: actor?.name || actor?.fullName || 'Project team member',
        actorRole: actor?.role || 'EMPLOYEE',
        date: item.createdAt || item._id.getTimestamp?.() || new Date(),
      };
    });
    return jsonResponse({ timeline }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-HISTORY';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load project history right now.', code }, 500);
  }
}
