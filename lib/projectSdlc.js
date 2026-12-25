const { getCollection } = require('./db');
const Project = require('../models/Project');
const ProjectPhase = require('../models/ProjectPhase');

const phaseDefinitions = [
  { name: 'Requirement Analysis', order: 1, weight: 10 },
  { name: 'Planning', order: 2, weight: 10 },
  { name: 'Design', order: 3, weight: 15 },
  { name: 'Development', order: 4, weight: 35 },
  { name: 'Testing', order: 5, weight: 15 },
  { name: 'Deployment', order: 6, weight: 10 },
  { name: 'Maintenance', order: 7, weight: 5 },
];

let phaseIndexPromise;

function progressStatus(progressPercent) {
  if (progressPercent >= 100) return 'Completed';
  if (progressPercent > 0) return 'In Progress';
  return 'Not Started';
}

function calculateWeightedProgress(phases = []) {
  const totalWeight = phases.reduce((total, phase) => total + Number(phase.weight || 0), 0);
  if (!totalWeight) return 0;
  return Math.round(phases.reduce((total, phase) => total + Number(phase.weight || 0) * Number(phase.progressPercent || 0), 0) / totalWeight);
}

async function ensureProjectPhases(projectId, updatedBy = null) {
  const collection = await getCollection('projectPhases');
  if (!phaseIndexPromise) {
    phaseIndexPromise = collection.createIndex({ projectId: 1, order: 1 }, { unique: true, name: 'one_sdlc_phase_per_project_order' });
  }
  await phaseIndexPromise;
  const now = new Date();
  await Promise.all(phaseDefinitions.map(async (definition) => {
    try {
      await collection.updateOne(
        { projectId, order: definition.order },
        {
          $setOnInsert: {
            projectId,
            ...definition,
            status: 'Not Started',
            progressPercent: 0,
            notes: '',
            updatedBy,
            updatedAt: now,
            createdAt: now,
          },
        },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }));

  const phases = await ProjectPhase.find({ projectId }).sort({ order: 1 }).lean();
  const progressPercent = calculateWeightedProgress(phases);
  await Project.findByIdAndUpdate(projectId, { progressPercent, completionPercentage: progressPercent });
  return { phases, progressPercent };
}

async function refreshProjectProgress(projectId) {
  const phases = await ProjectPhase.find({ projectId }).sort({ order: 1 }).lean();
  const progressPercent = calculateWeightedProgress(phases);
  await Project.findByIdAndUpdate(projectId, { progressPercent, completionPercentage: progressPercent });
  return { phases, progressPercent };
}

module.exports = {
  phaseDefinitions,
  progressStatus,
  calculateWeightedProgress,
  ensureProjectPhases,
  refreshProjectProgress,
};