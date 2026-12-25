const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const ProjectRequest = require('../../../../../models/ProjectRequest');
const Project = require('../../../../../models/Project');
const User = require('../../../../../models/User');
const Activity = require('../../../../../models/Activity');
const { z } = require('zod');
const { isValidDate } = require('../../../../../lib/projectRequestValidation');
const { ensureProjectPhases } = require('../../../../../lib/projectSdlc');

const actionSchema = z.object({
  action: z.enum(['Under Review', 'Needs Clarification', 'Rejected', 'Accepted']).optional(),
  responseMessage: z.string().trim().max(2000).optional().or(z.literal('')),
  adminNotes: z.string().trim().max(4000).optional(),
  employeeIds: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).max(100).optional(),
  startDate: z.string().refine(isValidDate, 'Start date must be a valid date.').optional(),
  endDate: z.string().refine(isValidDate, 'End date must be a valid date.').optional(),
});

export async function PATCH(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['ADMIN']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    const parsed = actionSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid action.' }, 400);
    const data = parsed.data;
    if (!data.action && data.adminNotes === undefined) return jsonResponse({ message: 'Choose an action or provide internal notes.' }, 400);
    if (!data.action) {
      await connect();
      const request = await ProjectRequest.findById(requestId).lean();
      if (!request) return jsonResponse({ message: 'Project request not found.' }, 404);
      await ProjectRequest.findByIdAndUpdate(requestId, { adminNotes: data.adminNotes, updatedAt: new Date() });
      return jsonResponse({ message: 'Internal notes saved.' }, 200);
    }
    if (data.action === 'Needs Clarification' && !data.responseMessage?.trim()) return jsonResponse({ message: 'A clarification message is required.' }, 400);
    if (data.action === 'Rejected' && !data.responseMessage?.trim()) return jsonResponse({ message: 'A rejection reason is required.' }, 400);
    if (data.action === 'Accepted' && !data.startDate) return jsonResponse({ message: 'Choose a project start date.' }, 400);
    if (data.startDate && data.endDate && new Date(data.endDate) < new Date(data.startDate)) return jsonResponse({ message: 'The project end date must be on or after its start date.' }, 400);

    await connect();
    const request = await ProjectRequest.findById(requestId).lean();
    if (!request) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (['Accepted', 'Rejected'].includes(request.status)) return jsonResponse({ message: 'This request has already been resolved.' }, 409);
    const employeeIds = data.employeeIds || [];
    if (data.action === 'Accepted') {
      const uniqueIds = [...new Set(employeeIds)];
      if (uniqueIds.length !== employeeIds.length) return jsonResponse({ message: 'Remove duplicate employee assignments.' }, 400);
      const employees = uniqueIds.length ? await User.find({ _id: { $in: uniqueIds }, role: 'EMPLOYEE' }).select('_id').lean() : [];
      if (employees.length !== uniqueIds.length) return jsonResponse({ message: 'All assigned employees must be valid team members.' }, 400);
      const client = await User.findById(request.client).lean();
      if (!client || !['CLIENT', 'Client'].includes(client.role)) return jsonResponse({ message: 'The request client is no longer available.' }, 400);

      const project = await Project.create({
        name: request.title,
        description: request.description,
        clientId: request.client,
        employeeIds: uniqueIds,
        startDate: new Date(`${data.startDate}T00:00:00.000Z`),
        endDate: new Date(`${data.endDate || new Date(request.expectedDeadline).toISOString().slice(0, 10)}T00:00:00.000Z`),
        status: 'ON_TRACK',
        deliveryStatus: 'In Progress',
        deliveryCycle: 1,
        deliveryNote: '',
        deliveryFeedback: '',
        handoverMessage: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await ensureProjectPhases(project._id, user._id);
      const now = new Date();
      await ProjectRequest.findByIdAndUpdate(requestId, {
        status: 'Accepted',
        adminNotes: data.adminNotes ?? request.adminNotes ?? '',
        adminResponseMessage: data.responseMessage || 'Your project request has been accepted.',
        convertedProject: project._id,
        updatedAt: now,
      });
      await Activity.updateMany({ projectRequestId: request._id }, { $set: { projectId: project._id } });
      await Activity.create({
        projectId: project._id,
        projectRequestId: request._id,
        actorId: user._id,
        type: 'PROJECT_REQUEST_STATUS_CHANGED',
        description: `Project request status changed from ${request.status} to Accepted.`,
        createdAt: now,
      });
      await Activity.create({
        projectId: project._id,
        projectRequestId: request._id,
        actorId: user._id,
        type: 'PROJECT_REQUEST_ACCEPTED',
        description: `Project request accepted and converted to ${project.name}.`,
        createdAt: now,
      });
      return jsonResponse({ message: 'Request accepted and project created.', projectId: project._id.toString() }, 200);
    }

    const now = new Date();
    const nextStatus = data.action;
    await ProjectRequest.findByIdAndUpdate(requestId, {
      status: nextStatus,
      adminNotes: data.adminNotes ?? request.adminNotes ?? '',
      adminResponseMessage: data.responseMessage ?? request.adminResponseMessage ?? '',
      updatedAt: now,
    });
    await Activity.create({
      ...(request.convertedProject ? { projectId: request.convertedProject } : {}),
      projectRequestId: request._id,
      actorId: user._id,
      type: 'PROJECT_REQUEST_STATUS_CHANGED',
      description: `Project request status changed from ${request.status} to ${nextStatus}.`,
      createdAt: now,
    });
    return jsonResponse({ message: 'Project request updated.' }, 200);
  } catch (error) {
    console.error('[admin/project-requests] Failed to update request', error);
    return jsonResponse({ message: 'Unable to update the project request right now.' }, 500);
  }
}