const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject } = require('../../../../../../lib/employee');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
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
    const sdlc = await ensureProjectPhases(access.project._id);
    return jsonResponse(sdlc, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-SDLC';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load SDLC progress right now.', code }, 500);
  }
}
