const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const EmployeeCheckIn = require('../../../../../models/EmployeeCheckIn');
const ClientFeedback = require('../../../../../models/ClientFeedback');
const Risk = require('../../../../../models/Risk');
const Activity = require('../../../../../models/Activity');
const User = require('../../../../../models/User');
const Project = require('../../../../../models/Project');
const { getIsoWeekStart } = require('../../../../../lib/employee');
const { getAssignedClientProject } = require('../../../../../lib/client');
const { computeHealth } = require('../../../../../lib/healthScore');
const { ensureProjectPhases } = require('../../../../../lib/projectSdlc');
const ProjectFinalReview = require('../../../../../models/ProjectFinalReview');
const DeliveryPackage = require('../../../../../models/DeliveryPackage');
const { decryptDeliverySecret } = require('../../../../../lib/deliveryEncryption');

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);

    await connect();
    const access = await getAssignedClientProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const project = access.project;
    const sdlc = await ensureProjectPhases(project._id);
    const weekStartDate = getIsoWeekStart();

    const [checkins, feedbacks, risks, activities] = await Promise.all([
      EmployeeCheckIn.find({ projectId }).sort({ createdAt: -1, _id: -1 }).lean(),
      ClientFeedback.find({ projectId, clientId: user._id }).sort({ createdAt: -1, _id: -1 }).lean(),
      Risk.find({ projectId }).sort({ createdAt: -1, _id: -1 }).lean(),
      Activity.find({ projectId }).sort({ createdAt: -1, _id: -1 }).limit(200).lean(),
    ]);

    const actorIds = new Set();
    checkins.forEach((checkin) => {
      if (checkin.employeeId) actorIds.add(checkin.employeeId.toString());
    });
    feedbacks.forEach((feedback) => {
      if (feedback.clientId) actorIds.add(feedback.clientId.toString());
    });
    risks.forEach((risk) => {
      if (risk.createdBy) actorIds.add(risk.createdBy.toString());
    });
    activities.forEach((activity) => {
      if (activity.actorId) actorIds.add(activity.actorId.toString());
    });
    const actors = actorIds.size
      ? await User.find({ _id: { $in: [...actorIds] } }).select('_id name role').lean()
      : [];
    const actorById = new Map(actors.map((actor) => [actor._id.toString(), actor]));
    const timeline = [
      ...checkins.map((checkin) => {
        const actor = actorById.get(checkin.employeeId?.toString());
        return {
          id: `checkin-${checkin._id}`,
          type: 'CHECKIN_SUBMITTED',
          date: checkin.createdAt || checkin.weekStartDate,
          actorName: actor?.name || 'Project team',
          actorRole: actor?.role || 'EMPLOYEE',
          description: `Weekly check-in: ${(checkin.progressSummary || 'Progress updated').slice(0, 240)}`,
        };
      }),
      ...feedbacks.map((feedback) => {
        const actor = actorById.get(feedback.clientId?.toString());
        const issueText = feedback.issueFlagged && feedback.issueDescription
          ? ` Issue flagged: ${feedback.issueDescription.slice(0, 180)}`
          : feedback.issueFlagged ? ' An issue was flagged.' : '';
        return {
          id: `feedback-${feedback._id}`,
          type: 'FEEDBACK_SUBMITTED',
          date: feedback.createdAt || feedback.weekStartDate,
          actorName: actor?.name || user.name || 'Client',
          actorRole: actor?.role || 'CLIENT',
          description: `Client feedback submitted (${feedback.satisfactionRating}/5 satisfaction).${issueText}`,
        };
      }),
      ...risks.map((risk) => {
        const actor = actorById.get(risk.createdBy?.toString());
        return {
          id: `risk-${risk._id}`,
          type: 'RISK_CREATED',
          date: risk.createdAt || risk._id.getTimestamp(),
          actorName: actor?.name || 'Project team',
          actorRole: actor?.role || 'EMPLOYEE',
          description: `Risk reported: ${risk.title} (${risk.status || 'OPEN'}).`,
        };
      }),
      ...activities.flatMap((activity) => {
        const actor = actorById.get(activity.actorId?.toString());
        const date = activity.createdAt || activity._id.getTimestamp();
        if (activity.type === 'PROJECT_STATUS_CHANGED') {
          return [{
            id: `activity-${activity._id}`,
            type: activity.type,
            date,
            actorName: actor?.name || 'Project team',
            actorRole: actor?.role || 'TEAM',
            description: activity.description || 'Project status updated.',
          }];
        }
        if (activity.type === 'RISK_UPDATED') {
          const title = activity.description?.match(/^Risk "(.+)" /)?.[1];
          if (!title) return [];
          const statusChanged = activity.description.includes('status changed');
          return [{
            id: `activity-${activity._id}`,
            type: activity.type,
            date,
            actorName: actor?.name || 'Project team',
            actorRole: actor?.role || 'EMPLOYEE',
            description: statusChanged ? `Risk status updated: ${title}.` : `Risk details updated: ${title}.`,
          }];
        }
        if (['PROJECT_REQUEST_SUBMITTED', 'PROJECT_REQUEST_STATUS_CHANGED', 'PROJECT_REQUEST_ACCEPTED'].includes(activity.type)) {
          const description = activity.type === 'PROJECT_REQUEST_SUBMITTED'
            ? 'A project request was submitted.'
            : activity.type === 'PROJECT_REQUEST_ACCEPTED'
              ? `Your request was accepted and converted into ${project.name}.`
              : `Your project request status was updated: ${activity.description?.match(/to (.+)\.$/)?.[1] || 'updated'}.`;
          return [{
            id: `activity-${activity._id}`,
            type: activity.type,
            date,
            actorName: actor?.name || 'Project team',
            actorRole: actor?.role || 'TEAM',
            description,
          }];
        }
        if (['PROJECT_TASK_CREATED', 'PROJECT_TASK_STATUS_CHANGED', 'PROJECT_TASK_PROGRESS_UPDATED'].includes(activity.type)) {
          return [{
            id: `activity-${activity._id}`,
            type: activity.type,
            date,
            actorName: actor?.name || 'Project team',
            actorRole: actor?.role || 'TEAM',
            description: 'The project team updated project work.',
          }];
        }
        if (['DELIVERY_SUBMITTED_TO_ADMIN', 'DELIVERY_CHANGES_REQUESTED', 'PROJECT_HANDED_OVER_TO_CLIENT', 'CLIENT_FINAL_REVIEW_SUBMITTED', 'PROJECT_COMPLETED', 'PROJECT_REOPENED_FOR_REVISION'].includes(activity.type)) {
          const descriptions = {
            DELIVERY_SUBMITTED_TO_ADMIN: 'The team submitted the project for delivery review.',
            DELIVERY_CHANGES_REQUESTED: 'The team is addressing requested delivery changes.',
            PROJECT_HANDED_OVER_TO_CLIENT: 'The project was handed over to you.',
            CLIENT_FINAL_REVIEW_SUBMITTED: 'A final review was submitted.',
            PROJECT_COMPLETED: 'The project was accepted and completed.',
            PROJECT_REOPENED_FOR_REVISION: 'The project is being updated following a revision request.',
          };
          return [{ id: `activity-${activity._id}`, type: activity.type, date, actorName: actor?.name || 'Project team', actorRole: actor?.role || 'TEAM', description: descriptions[activity.type] }];
        }
        if (activity.type === 'SDLC_PHASE_UPDATED') {
          return [{ id: `activity-${activity._id}`, type: activity.type, date, actorName: actor?.name || 'Project team', actorRole: actor?.role || 'TEAM', description: activity.description || 'SDLC progress updated.' }];
        }
        return [];
      }),
    ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    const finalReview = await ProjectFinalReview.findOne({ projectId: project._id }).sort({ cycle: -1 }).lean();
    const savedDeliveryPackage = project.handedOverDeliveryPackageId
      ? await DeliveryPackage.findById(project.handedOverDeliveryPackageId).lean()
      : null;
    let deliveryPackage = null;
    if (
      [Project.DELIVERY_STATUS.HANDED_OVER, Project.DELIVERY_STATUS.CLIENT_ACCEPTED, Project.DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT]
        .includes(Project.normalizeDeliveryStatus(project.deliveryStatus))
      &&
      savedDeliveryPackage
      && savedDeliveryPackage.projectId.toString() === project._id.toString()
    ) {
      deliveryPackage = {
          githubUrl: savedDeliveryPackage.githubUrl,
          liveUrl: savedDeliveryPackage.liveUrl,
          loginUrlOrNote: savedDeliveryPackage.loginUrlOrNote || '',
          submittedAt: savedDeliveryPackage.createdAt,
        };
      try {
          const adminUsername = decryptDeliverySecret(savedDeliveryPackage.encryptedAdminUsername);
          const adminPassword = decryptDeliverySecret(savedDeliveryPackage.encryptedAdminPassword);
        deliveryPackage.adminUsername = adminUsername;
        deliveryPackage.adminPassword = adminPassword;
        deliveryPackage.credentialsStatus = 'ok';
      } catch (error) {
        deliveryPackage.credentialsStatus = ['KEY_MISSING', 'KEY_INVALID'].includes(error?.code)
          ? 'key_problem'
          : 'unreadable';
        deliveryPackage.credentialsMessage = 'Your sign-in details could not be read. Please contact the project team.';
        if (process.env.NODE_ENV === 'development') {
          const errorCode = error?.cause?.code || error?.code || error?.name || 'UNKNOWN';
          const errorMessage = error?.cause?.message || error?.message || 'Unknown decryption error';
          console.error(`[client/project-delivery][${errorCode}] Credential decryption failed: ${errorMessage}`);
        }
      }
    }
    const health = computeHealth({ project: { ...project, progressPercent: sdlc.progressPercent }, checkins, feedbacks, risks, finalReviews: finalReview ? [finalReview] : [] });
    const weekFeedback = feedbacks.find(
      (feedback) => new Date(feedback.weekStartDate).getTime() === weekStartDate.getTime()
    ) || null;

    void timeline;
    return jsonResponse({
      project: {
        _id: project._id.toString(),
        name: project.name,
        description: project.description || '',
        startDate: project.startDate || null,
        endDate: project.endDate || null,
        status: project.status || health.status,
        healthScore: Number.isFinite(project.healthScore) ? project.healthScore : health.score,
        phases: sdlc.phases.map(({ name, order, status, progressPercent, notes, updatedAt }) => ({ name, order, status, progressPercent, notes, updatedAt })),
        progressPercent: sdlc.progressPercent,
        deliveryStatus: Project.normalizeDeliveryStatus(project.deliveryStatus),
        deliveryCycle: Number(project.deliveryCycle || 1),
        handoverMessage: project.handoverMessage || '',
        finalReview,
      },
      weekStartDate: weekStartDate.toISOString(),
      weekFeedback,
      feedbackHistory: feedbacks,
      deliveryPackage,
    }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[client/project] Failed to load client project', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to load this project right now.' }, 500);
  }
}
