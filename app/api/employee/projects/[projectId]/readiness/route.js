const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject } = require('../../../../../../lib/employee');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const { getDeliveryReadiness } = require('../../../../../../lib/deliveryReadiness');
const { logEmployeeProjectError } = require('../../../../../../lib/employeeProjectErrors');
const { DELIVERY_STATUS, normalizeDeliveryStatus } = require('../../../../../../lib/deliveryStatus');

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);

    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    await ensureProjectPhases(access.project._id);
    const deliveryStatus = normalizeDeliveryStatus(access.project.deliveryStatus);
    const readiness = await getDeliveryReadiness(access.project, user._id);
    let result;
    if (
      deliveryStatus === DELIVERY_STATUS.CLIENT_ACCEPTED
      || (deliveryStatus === DELIVERY_STATUS.IN_PROGRESS && String(access.project.status || '').toUpperCase() === 'COMPLETED')
    ) {
      result = { ready: false, state: 'accepted', reasons: ['The client accepted the project.'] };
    } else if (deliveryStatus === DELIVERY_STATUS.HANDED_OVER) {
      result = { ready: false, state: 'handed_over', reasons: ['Delivered to the client.'] };
    } else if ([DELIVERY_STATUS.SUBMITTED_TO_ADMIN, DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT].includes(deliveryStatus)) {
      result = {
        ready: false,
        state: 'already_submitted',
        reasons: [deliveryStatus === DELIVERY_STATUS.SUBMITTED_TO_ADMIN
          ? 'Submitted, waiting for admin review.'
          : 'A client revision request is waiting for admin review.'],
      };
    } else if (deliveryStatus === DELIVERY_STATUS.CHANGES_REQUESTED) {
      result = { ready: readiness.ready, state: 'changes_requested', reasons: readiness.reasons };
    } else if (deliveryStatus === DELIVERY_STATUS.IN_PROGRESS) {
      result = {
        ready: readiness.ready,
        state: readiness.ready ? 'can_submit' : 'not_ready',
        reasons: readiness.reasons,
      };
    } else {
      result = { ready: false, state: 'already_submitted', reasons: ['This project is not available for employee submission.'] };
    }
    return jsonResponse(result, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-READY';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to check delivery readiness right now.', code }, 500);
  }
}
