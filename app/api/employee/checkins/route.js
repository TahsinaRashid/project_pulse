const { connect, getCollection, ObjectId } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const EmployeeCheckIn = require('../../../../models/EmployeeCheckIn');
const {
  getIsoWeekStart,
  ensureCheckInUniqueIndex,
  getAssignedProject,
  recordActivity,
  recalculateProjectHealth,
} = require('../../../../lib/employee');
const { z } = require('zod');
const ProjectPhase = require('../../../../models/ProjectPhase');
const { phaseDefinitions, progressStatus, ensureProjectPhases, refreshProjectProgress } = require('../../../../lib/projectSdlc');
const { logEmployeeProjectError } = require('../../../../lib/employeeProjectErrors');

const phaseUpdateSchema = z.object({
  name: z.enum(phaseDefinitions.map((phase) => phase.name)),
  progressPercent: z.number().int().min(0).max(100),
  notes: z.string().trim().max(2000).optional().default(''),
});

const checkinSchema = z.object({
  projectId: z.string().refine((value) => ObjectId.isValid(value), 'Invalid project ID.'),
  progressSummary: z.string().trim().min(1, 'Progress summary is required.').max(2000),
  blockers: z.string().trim().max(2000).optional().default(''),
  confidenceLevel: z.number().int().min(1).max(5),
  phases: z.array(phaseUpdateSchema).length(7).optional(),
}).superRefine((value, context) => {
  if (value.phases && new Set(value.phases.map((phase) => phase.name)).size !== phaseDefinitions.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Include each SDLC phase exactly once.' });
  }
});

export async function GET(req) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const projectId = new URL(req.url).searchParams.get('projectId');
    if (!projectId || !ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);

    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const collection = await getCollection('employeeCheckIns');
    const ids = [access.project._id, access.project._id.toString()];
    const weekStartDate = getIsoWeekStart();
    const checkin = await collection.findOne({
      projectId: { $in: ids },
      employeeId: { $in: [user._id, user._id.toString()] },
      weekStartDate,
    });
    return jsonResponse({ checkin, weekStartDate }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-CHECKIN';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load your weekly check-in right now.', code }, 500);
  }
}

export async function POST(req) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    let body;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ message: 'Request body must be valid JSON.' }, 400);
    }
    const parsed = checkinSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid check-in.' }, 400);

    await connect();
    const access = await getAssignedProject(parsed.data.projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    await ensureCheckInUniqueIndex();

    const weekStartDate = getIsoWeekStart();
    const existing = await EmployeeCheckIn.findOne({ projectId: access.project._id, employeeId: user._id, weekStartDate }).lean();
    if (existing) return jsonResponse({ message: 'You have already submitted this week’s check-in for this project.' }, 409);

    await ensureProjectPhases(access.project._id);
    if (parsed.data.phases) {
      const currentPhases = await ProjectPhase.find({ projectId: access.project._id }).sort({ order: 1 }).lean();
      for (const phaseUpdate of parsed.data.phases) {
        const phase = currentPhases.find((entry) => entry.name === phaseUpdate.name);
        const status = progressStatus(phaseUpdate.progressPercent);
        const changed = phase.progressPercent !== phaseUpdate.progressPercent || (phase.notes || '') !== phaseUpdate.notes;
        await ProjectPhase.updateOne(
          { _id: phase._id },
          { $set: { progressPercent: phaseUpdate.progressPercent, status, notes: phaseUpdate.notes, updatedBy: user._id, updatedAt: new Date() } }
        );
        if (changed) {
          await recordActivity({
            projectId: access.project._id,
            actorId: user._id,
            type: 'SDLC_PHASE_UPDATED',
            description: `${phase.name} progress updated to ${phaseUpdate.progressPercent}%.`,
          });
        }
      }
    }
    const { progressPercent } = await refreshProjectProgress(access.project._id);
    const checkin = await EmployeeCheckIn.create({
      projectId: parsed.data.projectId,
      progressSummary: parsed.data.progressSummary,
      blockers: parsed.data.blockers,
      confidenceLevel: parsed.data.confidenceLevel,
      completionPercentage: progressPercent,
      employeeId: user._id,
      weekStartDate,
      createdAt: new Date(),
    });
    await recordActivity({
      projectId: access.project._id,
      actorId: user._id,
      type: 'CHECKIN_SUBMITTED',
      description: 'Weekly check-in submitted.',
    });
    const health = await recalculateProjectHealth(access.project._id, user._id);
    return jsonResponse({ checkin, health, progressPercent }, 201);
  } catch (error) {
    if (error.code === 11000) {
      return jsonResponse({ message: 'You have already submitted this week’s check-in for this project.' }, 409);
    }
    const code = 'EPR-CHECKIN-SAVE';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to submit your check-in right now.', code }, 500);
  }
}
