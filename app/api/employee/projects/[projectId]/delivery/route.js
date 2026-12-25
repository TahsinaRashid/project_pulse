const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject, recordActivity } = require('../../../../../../lib/employee');
const { ensureProjectPhases } = require('../../../../../../lib/projectSdlc');
const ProjectTask = require('../../../../../../models/ProjectTask');
const Project = require('../../../../../../models/Project');
const { z } = require('zod');

const submitSchema = z.object({ deliveryNote: z.string().trim().min(1).max(4000) });

export async function POST(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    let body;
    try { body = await req.json(); } catch { return jsonResponse({ message: 'Request body must be valid JSON.' }, 400); }
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid delivery note.' }, 400);

    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    if (!['In Progress', 'Changes Requested'].includes(access.project.deliveryStatus || 'In Progress')) {
      return jsonResponse({ message: 'This project is not ready for Admin review.' }, 409);
    }
    const { progressPercent } = await ensureProjectPhases(access.project._id);
    const tasks = await ProjectTask.find({ project: access.project._id }).select('status').lean();
    const allTasksDone = tasks.length > 0 && tasks.every((task) => task.status === 'Done');
    if (progressPercent < 100 && !allTasksDone) {
      return jsonResponse({ message: 'Reach 100% SDLC progress or finish all project tasks before submitting.' }, 409);
    }

    const now = new Date();
    await Project.findByIdAndUpdate(access.project._id, {
      deliveryStatus: 'Submitted to Admin',
      deliveryNote: parsed.data.deliveryNote,
      deliveryFeedback: '',
      deliverySubmittedBy: user._id,
      deliverySubmittedAt: now,
      updatedAt: now,
    });
    await recordActivity({ projectId: access.project._id, actorId: user._id, type: 'DELIVERY_SUBMITTED_TO_ADMIN', description: 'Project delivery submitted for Admin review.' });
    return jsonResponse({ message: 'Project submitted to Admin for review.' }, 200);
  } catch (error) {
    console.error('[employee/project-delivery] Failed to submit delivery', error);
    return jsonResponse({ message: 'Unable to submit project delivery right now.' }, 500);
  }
}