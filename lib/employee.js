const { ObjectId, getCollection } = require('./db');
const Project = require('../models/Project');
const Activity = require('../models/Activity');
const EmployeeCheckIn = require('../models/EmployeeCheckIn');
const ClientFeedback = require('../models/ClientFeedback');
const Risk = require('../models/Risk');
const ProjectFinalReview = require('../models/ProjectFinalReview');
const { computeHealth } = require('./healthScore');

let checkInIndexPromise;

function sameMongoId(left, right) {
  if (left == null || right == null) return false;
  const toComparable = (value) => {
    if (typeof value === 'string') return value.toLowerCase();
    if (typeof value.toHexString === 'function') return value.toHexString().toLowerCase();
    return String(value).toLowerCase();
  };
  return toComparable(left) === toComparable(right);
}

function getIsoWeekStart(value = new Date()) {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return date;
}

async function ensureCheckInUniqueIndex() {
  if (!checkInIndexPromise) {
    checkInIndexPromise = getCollection('employeeCheckIns').then((collection) =>
      collection.createIndex(
        { projectId: 1, employeeId: 1, weekStartDate: 1 },
        { unique: true, name: 'one_employee_checkin_per_project_week' }
      )
    );
  }
  return checkInIndexPromise;
}

async function getAssignedProject(projectId, userId) {
  if (!ObjectId.isValid(String(projectId))) {
    return { project: null, status: 400, message: 'Invalid project ID.' };
  }

  const project = await Project.findById(projectId).lean();
  if (!project) return { project: null, status: 404, message: 'Project not found.' };

  const assigned = (project.employeeIds || []).some((id) => sameMongoId(id, userId));
  if (!assigned) return { project: null, status: 403, message: 'You are not assigned to this project.' };
  return { project, status: 200, message: null };
}

async function recordActivity({ projectId, actorId, type, description }) {
  return Activity.create({
    projectId,
    actorId,
    type,
    description,
    createdAt: new Date(),
  });
}

async function recalculateProjectHealth(projectId, actorId) {
  const [project, checkins, feedbacks, risks, finalReviews] = await Promise.all([
    Project.findById(projectId).lean(),
    EmployeeCheckIn.find({ projectId }).lean(),
    ClientFeedback.find({ projectId }).lean(),
    Risk.find({ projectId }).lean(),
    ProjectFinalReview.find({ projectId }).lean(),
  ]);
  if (!project) return null;

  const previousStatus = project.status;
  const { score, status } = computeHealth({ project, checkins, feedbacks, risks, finalReviews });
  await Project.findByIdAndUpdate(projectId, { healthScore: score, status });

  if (previousStatus !== status) {
    await recordActivity({
      projectId,
      actorId,
      type: 'PROJECT_STATUS_CHANGED',
      description: `Project status changed from ${previousStatus} to ${status}.`,
    });
  }
  return { score, status };
}

module.exports = {
  getIsoWeekStart,
  sameMongoId,
  ensureCheckInUniqueIndex,
  getAssignedProject,
  recordActivity,
  recalculateProjectHealth,
};
