const { connect, ObjectId, getCollection } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject } = require('../../../../../../lib/employee');
const { computeHealth } = require('../../../../../../lib/healthScore');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const ClientFeedback = require('../../../../../../models/ClientFeedback');
const Risk = require('../../../../../../models/Risk');
const ProjectFinalReview = require('../../../../../../models/ProjectFinalReview');
const { logEmployeeProjectError } = require('../../../../../../lib/employeeProjectErrors');

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);

    const checkinCollection = await getCollection('employeeCheckIns');
    const projectIds = [access.project._id, access.project._id.toString()];
    const [checkins, feedbacks, risks, finalReviews, sdlc] = await Promise.all([
      checkinCollection.find({ projectId: { $in: projectIds } }).toArray(),
      ClientFeedback.find({ projectId: access.project._id }).lean(),
      Risk.find({ projectId: access.project._id }).lean(),
      ProjectFinalReview.find({ projectId: access.project._id }).lean(),
      ensureProjectPhases(access.project._id),
    ]);
    const health = computeHealth({
      project: { ...access.project, progressPercent: sdlc.progressPercent },
      checkins,
      feedbacks,
      risks,
      finalReviews,
    });
    return jsonResponse({ health }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-HEALTH';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load project health right now.', code }, 500);
  }
}
