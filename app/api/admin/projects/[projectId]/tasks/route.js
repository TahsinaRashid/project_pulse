const { connect, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const Project = require('../../../../../../models/Project');
const ProjectTask = require('../../../../../../models/ProjectTask');
const ProjectRequest = require('../../../../../../models/ProjectRequest');
const Activity = require('../../../../../../models/Activity');
const User = require('../../../../../../models/User');
const { z } = require('zod');
const { isValidDate } = require('../../../../../../lib/projectRequestValidation');

const taskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  sdlcPhase: z.enum(['Requirement Analysis', 'Planning', 'Design', 'Development', 'Testing', 'Deployment', 'Maintenance']),
  assignedTo: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).min(1).max(100),
  priority: z.enum(['Must Have', 'Should Have', 'Nice to Have']),
  dueDate: z.string().refine(isValidDate, 'Due date must be a valid date.'),
  requirementTitle: z.string().trim().max(160).optional().or(z.literal('')),
});

export async function GET(req, { params }) {
  try {
    const { response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    await connect();
    const project = await Project.findById(projectId).lean();
    if (!project) return jsonResponse({ message: 'Project not found.' }, 404);
    const [tasks, request] = await Promise.all([
      ProjectTask.find({ project: project._id }).sort({ createdAt: -1 }).lean(),
      ProjectRequest.findOne({ convertedProject: project._id }).lean(),
    ]);
    const ids = [...new Set(tasks.flatMap((task) => [...(task.assignedTo || []), task.createdBy].filter(Boolean).map((id) => id.toString())))];
    const people = ids.length ? await User.find({ _id: { $in: ids } }).select('_id name role').lean() : [];
    const peopleById = new Map(people.map((person) => [person._id.toString(), person]));
    return jsonResponse({
      tasks: tasks.map((task) => ({ ...task, assignees: (task.assignedTo || []).map((id) => peopleById.get(id.toString())).filter(Boolean) })),
      requirements: request?.requirements || [],
    }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[admin/project-tasks] Failed to load tasks', error);
    return jsonResponse({ message: 'Unable to load project tasks right now.' }, 500);
  }
}

export async function POST(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    const parsed = taskSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid task data.' }, 400);
    await connect();
    const project = await Project.findById(projectId).lean();
    if (!project) return jsonResponse({ message: 'Project not found.' }, 404);
    const assignedTo = [...new Set(parsed.data.assignedTo)];
    if (assignedTo.length !== parsed.data.assignedTo.length) return jsonResponse({ message: 'Remove duplicate employee assignments.' }, 400);
    if (assignedTo.some((id) => !(project.employeeIds || []).some((projectEmployeeId) => projectEmployeeId.toString() === id))) {
      return jsonResponse({ message: 'Tasks can only be assigned to employees on this project team.' }, 400);
    }
    const task = await ProjectTask.create({
      ...parsed.data,
      sourceRequirementTitle: parsed.data.requirementTitle || '',
      project: project._id,
      assignedTo,
      dueDate: new Date(`${parsed.data.dueDate}T00:00:00.000Z`),
      status: 'To Do',
      createdBy: user._id,
      progressNote: '',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await Activity.create({
      projectId: project._id,
      taskId: task._id,
      actorId: user._id,
      type: 'PROJECT_TASK_CREATED',
      description: `Task created: ${task.title}.`,
      createdAt: new Date(),
    });
    return jsonResponse({ task }, 201);
  } catch (error) {
    console.error('[admin/project-tasks] Failed to create task', error);
    return jsonResponse({ message: 'Unable to create the project task right now.' }, 500);
  }
}