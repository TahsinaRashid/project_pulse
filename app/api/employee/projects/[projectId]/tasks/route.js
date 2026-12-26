const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedProject } = require('../../../../../../lib/employee');
const ProjectTask = require('../../../../../../models/ProjectTask');
const Activity = require('../../../../../../models/Activity');
const { logEmployeeProjectError } = require('../../../../../../lib/employeeProjectErrors');
const { z } = require('zod');

const taskUpdateSchema = z.object({
  taskId: z.string().regex(/^[a-fA-F0-9]{24}$/),
  status: z.enum(['To Do', 'In Progress', 'Done']),
  progressNote: z.string().trim().max(500).optional().or(z.literal('')),
});

export async function GET(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const tasks = await ProjectTask.find({ project: access.project._id, assignedTo: user._id }).sort({ dueDate: 1 }).lean();
    return jsonResponse({ tasks: tasks.map((task) => ({
      _id: task._id,
      title: task.title,
      description: task.description,
      sdlcPhase: task.sdlcPhase,
      priority: task.priority,
      dueDate: task.dueDate,
      status: task.status,
      progressNote: task.progressNote || '',
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    })) }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    const code = 'EPR-TASKS';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to load your tasks right now.', code }, 500);
  }
}

export async function PATCH(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['EMPLOYEE']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    const parsed = taskUpdateSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid task update.' }, 400);
    await connect();
    const access = await getAssignedProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const task = await ProjectTask.findOne({ _id: parsed.data.taskId, project: access.project._id, assignedTo: user._id }).lean();
    if (!task) return jsonResponse({ message: 'Task not found or not assigned to you.' }, 404);
    const updatedAt = new Date();
    await ProjectTask.findByIdAndUpdate(task._id, {
      status: parsed.data.status,
      progressNote: parsed.data.progressNote || '',
      updatedAt,
    });
    const statusChanged = task.status !== parsed.data.status;
    const noteChanged = (parsed.data.progressNote || '') !== (task.progressNote || '');
    if (statusChanged || noteChanged) {
      const note = parsed.data.progressNote?.trim() ? ` Note: ${parsed.data.progressNote.trim()}` : '';
      await Activity.create({
        projectId: access.project._id,
        taskId: task._id,
        actorId: user._id,
        type: statusChanged ? 'PROJECT_TASK_STATUS_CHANGED' : 'PROJECT_TASK_PROGRESS_UPDATED',
        description: statusChanged ? `Task "${task.title}" updated to ${parsed.data.status}.${note}` : `Progress note added to task "${task.title}".${note}`,
        createdAt: updatedAt,
      });
    }
    return jsonResponse({ message: 'Task updated.' }, 200);
  } catch (error) {
    const code = 'EPR-TASK-SAVE';
    logEmployeeProjectError(code, error);
    return jsonResponse({ message: 'Unable to update the task right now.', code }, 500);
  }
}