const ProjectPhase = require('../models/ProjectPhase');
const { getCollection } = require('./db');
const { phaseDefinitions } = require('./projectSdlc');
const { sameMongoId } = require('./employee');
const { DELIVERY_STATUS } = require('./deliveryStatus');

async function getDeliveryReadiness(project, employeeId) {
  const assigned = (project.employeeIds || []).some((id) => sameMongoId(id, employeeId));
  if (!assigned) return { ready: false, reasons: ['You are not assigned to this project.'] };

  const taskCollection = await getCollection('projectTasks');
  const [phases, tasks] = await Promise.all([
    ProjectPhase.find({ projectId: project._id }).select('name progressPercent').lean(),
    taskCollection.find({ project: { $in: [project._id, project._id.toString()] } }).project({ status: 1 }).toArray(),
  ]);
  const phasesByName = new Map(phases.map((phase) => [phase.name, Number(phase.progressPercent)]));
  const incompletePhases = phaseDefinitions
    .filter((phase) => phasesByName.get(phase.name) !== 100)
    .map((phase) => phase.name);
  const unfinishedTaskCount = tasks.filter((task) => task.status !== 'Done').length;
  const allPhasesDone = incompletePhases.length === 0;
  const allTasksDone = tasks.length > 0 && unfinishedTaskCount === 0;
  const validDeliveryStatus = [DELIVERY_STATUS.IN_PROGRESS, DELIVERY_STATUS.CHANGES_REQUESTED]
    .includes(project.deliveryStatus || DELIVERY_STATUS.IN_PROGRESS);
  const ready = validDeliveryStatus && (allPhasesDone || allTasksDone);
  const reasons = [];

  if (!validDeliveryStatus) {
    reasons.push(`Delivery status is ${project.deliveryStatus}; only ${DELIVERY_STATUS.IN_PROGRESS} or ${DELIVERY_STATUS.CHANGES_REQUESTED} projects can be submitted.`);
  }
  if (!ready && incompletePhases.length) {
    reasons.push(`${incompletePhases.length} of 7 steps are not at 100 percent: ${incompletePhases.join(', ')}`);
  }
  if (!ready && tasks.length > 0 && unfinishedTaskCount > 0) {
    reasons.push(`${unfinishedTaskCount} ${unfinishedTaskCount === 1 ? 'task is' : 'tasks are'} not Done`);
  }

  return { ready, reasons };
}

module.exports = { getDeliveryReadiness };
