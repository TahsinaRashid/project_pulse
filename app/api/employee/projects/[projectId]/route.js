const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const { getAssignedProject } = require('../../../../../lib/employee');
const { getDeliveryReadiness } = require('../../../../../lib/deliveryReadiness');
const { logEmployeeProjectError } = require('../../../../../lib/employeeProjectErrors');
const { normalizeDeliveryStatus } = require('../../../../../lib/deliveryStatus');

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);

    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    let readiness = null;
    let readinessErrorCode = null;
    try {
      readiness = await getDeliveryReadiness(access.project, user._id);
    } catch (error) {
      readinessErrorCode = 'EPR-READY';
      logEmployeeProjectError(readinessErrorCode, error);
    }
    return jsonResponse({
      project: {
        ...access.project,
        healthScore: access.project.healthScore ?? null,
        status: access.project.status || 'ON_TRACK',
        deliveryStatus: normalizeDeliveryStatus(access.project.deliveryStatus),
        deliveryNote: access.project.deliveryNote || '',
        deliveryFeedback: access.project.deliveryFeedback || '',
      },
      readiness,
      readinessErrorCode,
    }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-PROJECT';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load this project right now.', code }, 500);
  }
}
