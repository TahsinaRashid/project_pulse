const { connect, getCollection } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const Project = require('../../../../models/Project');
const ClientFeedback = require('../../../../models/ClientFeedback');
const EmployeeCheckIn = require('../../../../models/EmployeeCheckIn');
const Risk = require('../../../../models/Risk');
const { getIsoWeekStart } = require('../../../../lib/employee');
const { computeHealth } = require('../../../../lib/healthScore');
const { ensureProjectPhases } = require('../../../../lib/projectSdlc');
const ProjectFinalReview = require('../../../../models/ProjectFinalReview');

export async function GET(req) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    await connect();

    const projectCollection = await getCollection('projects');
    const projects = await projectCollection.find({
      $or: [
        { clientId: user._id },
        { clientId: user._id.toString() },
      ],
    }).sort({ updatedAt: -1 }).toArray();
    const phaseResults = await Promise.all(projects.map((project) => ensureProjectPhases(project._id)));
    const phasesByProject = new Map(phaseResults.map((result, index) => [projects[index]._id.toString(), result]));
    const projectIds = projects.map((project) => project._id);
    const weekStartDate = getIsoWeekStart();
    const [feedbacks, checkins, risks, finalReviews] = projectIds.length
      ? await Promise.all([
          ClientFeedback.find({ projectId: { $in: projectIds }, clientId: user._id }).sort({ createdAt: -1, _id: -1 }).lean(),
          EmployeeCheckIn.find({ projectId: { $in: projectIds } }).sort({ createdAt: -1, _id: -1 }).lean(),
          Risk.find({ projectId: { $in: projectIds } }).lean(),
          ProjectFinalReview.find({ projectId: { $in: projectIds } }).lean(),
        ])
      : [[], [], [], []];

    const currentWeekFeedback = new Set(
      feedbacks
        .filter((feedback) => new Date(feedback.weekStartDate).getTime() === weekStartDate.getTime())
        .map((feedback) => feedback.projectId.toString())
    );
    const latestFeedbackByProject = new Map();
    feedbacks.forEach((feedback) => {
      const projectId = feedback.projectId.toString();
      if (!latestFeedbackByProject.has(projectId)) latestFeedbackByProject.set(projectId, feedback);
    });

    const assignedProjects = projects.map((project) => {
      const projectId = project._id.toString();
      const projectCheckins = checkins.filter((checkin) => checkin.projectId.toString() === projectId);
      const sdlc = phasesByProject.get(projectId) || { phases: [], progressPercent: 0 };
      const projectReviews = finalReviews.filter((review) => review.projectId.toString() === projectId);
      const health = computeHealth({
        project: { ...project, progressPercent: sdlc.progressPercent },
        checkins: projectCheckins,
        feedbacks: feedbacks.filter((feedback) => feedback.projectId.toString() === projectId),
        risks: risks.filter((risk) => risk.projectId.toString() === projectId),
        finalReviews: projectReviews,
      });
      const latestFeedback = latestFeedbackByProject.get(projectId);

      return {
        _id: projectId,
        name: project.name,
        description: project.description || '',
        startDate: project.startDate || null,
        endDate: project.endDate || null,
        status: project.status || health.status,
        healthScore: health.score,
        phases: sdlc.phases.map(({ name, order, status, progressPercent, notes, updatedAt }) => ({ name, order, status, progressPercent, notes, updatedAt })),
        progressPercent: sdlc.progressPercent,
        deliveryStatus: Project.normalizeDeliveryStatus(project.deliveryStatus),
        deliveryCycle: Number(project.deliveryCycle || 1),
        handoverMessage: project.handoverMessage || '',
        finalReview: [...projectReviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null,
        lastFeedbackAt: latestFeedback?.createdAt || latestFeedback?.weekStartDate || null,
        feedbackSubmittedThisWeek: currentWeekFeedback.has(projectId),
      };
    });

    return jsonResponse({
      user: { id: user._id.toString(), name: user.name, role: user.role },
      projects: assignedProjects,
      stats: {
        totalProjects: projects.length,
        submittedThisWeek: currentWeekFeedback.size,
        pendingFeedback: projects.length - currentWeekFeedback.size,
      },
      weekStartDate: weekStartDate.toISOString(),
    }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[client/dashboard] Failed to load client dashboard', error);
    return jsonResponse({ message: 'Unable to load your dashboard right now.' }, 500);
  }
}
