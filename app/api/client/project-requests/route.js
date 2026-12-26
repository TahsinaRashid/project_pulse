const { connect } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const ProjectRequest = require('../../../../models/ProjectRequest');
const Activity = require('../../../../models/Activity');
const { projectRequestSchema } = require('../../../../lib/projectRequestValidation');
const { expireQuotesIfNeeded, publicProjectRequest } = require('../../../../lib/projectRequests');

export async function GET(req) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    await connect();
    const storedRequests = await ProjectRequest.find({ client: user._id }).sort({ createdAt: -1 }).lean();
    const requests = await expireQuotesIfNeeded(storedRequests);
    return jsonResponse({
      requests: requests.map(publicProjectRequest),
    }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    console.error('[client/project-requests] Failed to load requests', error);
    return jsonResponse({ message: 'Unable to load project requests right now.' }, 500);
  }
}

export async function POST(req) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const parsed = projectRequestSchema.safeParse(await req.json());
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid request data.' }, 400);

    await connect();
    const now = new Date();
    const request = await ProjectRequest.create({
      ...parsed.data,
      expectedDeadline: new Date(`${parsed.data.expectedDeadline}T00:00:00.000Z`),
      client: user._id,
      status: 'Submitted',
      adminNotes: '',
      adminResponseMessage: '',
      convertedProject: null,
      createdAt: now,
      updatedAt: now,
    });
    await Activity.create({
      projectRequestId: request._id,
      actorId: user._id,
      type: 'PROJECT_REQUEST_SUBMITTED',
      description: 'A new project request was submitted.',
      createdAt: now,
    });
    return jsonResponse({ request: publicProjectRequest(request) }, 201);
  } catch (error) {
    console.error('[client/project-requests] Failed to create request', error);
    return jsonResponse({ message: 'Unable to submit the project request right now.' }, 500);
  }
}