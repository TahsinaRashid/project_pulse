const { connect, ObjectId } = require('../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../lib/auth');
const ProjectRequest = require('../../../../../models/ProjectRequest');
const Activity = require('../../../../../models/Activity');
const { projectRequestSchema } = require('../../../../../lib/projectRequestValidation');

export async function PUT(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    const parsed = projectRequestSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid request data.' }, 400);

    await connect();
    const current = await ProjectRequest.findOne({ _id: requestId, client: user._id }).lean();
    if (!current) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (!['Submitted', 'Needs Clarification'].includes(current.status)) return jsonResponse({ message: 'This request can no longer be edited.' }, 409);
    const updated = await ProjectRequest.findByIdAndUpdate(requestId, {
      ...parsed.data,
      expectedDeadline: new Date(`${parsed.data.expectedDeadline}T00:00:00.000Z`),
      budgetRange: parsed.data.budgetRange || '',
      updatedAt: new Date(),
    });
    const { adminNotes, ...publicRequest } = updated;
    return jsonResponse({ request: publicRequest }, 200);
  } catch (error) {
    console.error('[client/project-requests] Failed to update request', error);
    return jsonResponse({ message: 'Unable to update the project request right now.' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { requestId } = await params;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);
    await connect();
    const current = await ProjectRequest.findOne({ _id: requestId, client: user._id }).lean();
    if (!current) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (!['Submitted', 'Needs Clarification'].includes(current.status)) return jsonResponse({ message: 'This request can no longer be cancelled.' }, 409);
    await ProjectRequest.deleteMany({ _id: requestId, client: user._id });
    await Activity.deleteMany({ projectRequestId: requestId });
    return jsonResponse({ message: 'Project request cancelled.' }, 200);
  } catch (error) {
    console.error('[client/project-requests] Failed to cancel request', error);
    return jsonResponse({ message: 'Unable to cancel the project request right now.' }, 500);
  }
}