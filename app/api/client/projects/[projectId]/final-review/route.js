const { connect, getCollection, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedClientProject } = require('../../../../../../lib/client');
const { recordActivity, recalculateProjectHealth } = require('../../../../../../lib/employee');
const ProjectFinalReview = require('../../../../../../models/ProjectFinalReview');
const Project = require('../../../../../../models/Project');
const { z } = require('zod');

const reviewSchema = z.object({
  overallRating: z.number().int().min(1).max(5),
  qualityRating: z.number().int().min(1).max(5),
  communicationRating: z.number().int().min(1).max(5),
  feedback: z.string().trim().min(10).max(4000),
  decision: z.enum(['Accept the project', 'Request revision']),
  revisionReason: z.string().trim().max(2000).optional().or(z.literal('')),
}).superRefine((value, context) => {
  if (value.decision === 'Request revision' && !value.revisionReason?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'A reason is required when requesting a revision.' });
  }
});

export async function POST(req, { params }) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    const { projectId } = await params;
    if (!ObjectId.isValid(projectId)) return jsonResponse({ message: 'Invalid project ID.' }, 400);
    let body;
    try { body = await req.json(); } catch { return jsonResponse({ message: 'Request body must be valid JSON.' }, 400); }
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid final review.' }, 400);

    await connect();
    const access = await getAssignedClientProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const project = access.project;
    if (project.deliveryStatus !== 'Approved and Handed Over') return jsonResponse({ message: 'This project is not awaiting a final review.' }, 409);
    const reviewCollection = await getCollection('projectFinalReviews');
    await reviewCollection.createIndex({ projectId: 1, cycle: 1 }, { unique: true, name: 'one_final_review_per_project_delivery_cycle' });
    const cycle = Number(project.deliveryCycle || 1);
    const existing = await ProjectFinalReview.findOne({ projectId: project._id, cycle }).lean();
    if (existing) return jsonResponse({ message: 'A final review has already been submitted for this delivery.' }, 409);

    const now = new Date();
    const review = await ProjectFinalReview.create({
      projectId: project._id,
      clientId: user._id,
      cycle,
      ...parsed.data,
      createdAt: now,
    });
    const accepted = parsed.data.decision === 'Accept the project';
    await Project.findByIdAndUpdate(project._id, accepted
      ? { status: 'COMPLETED', deliveryStatus: 'Client Accepted', clientAcceptedAt: now, updatedAt: now }
      : { deliveryStatus: 'Revision Requested by Client', clientRevisionReason: parsed.data.revisionReason, updatedAt: now });
    await recordActivity({
      projectId: project._id,
      actorId: user._id,
      type: 'CLIENT_FINAL_REVIEW_SUBMITTED',
      description: accepted ? `Client submitted final review (${parsed.data.overallRating}/5) and accepted the project.` : `Client submitted final review (${parsed.data.overallRating}/5) and requested a revision.`,
    });
    if (accepted) await recordActivity({ projectId: project._id, actorId: user._id, type: 'PROJECT_COMPLETED', description: 'Project completed after client acceptance.' });
    const health = await recalculateProjectHealth(project._id, user._id);
    return jsonResponse({ message: accepted ? 'Project accepted and completed.' : 'Revision request sent to the project team.', review, health }, 201);
  } catch (error) {
    if (error.code === 11000) return jsonResponse({ message: 'A final review has already been submitted for this delivery.' }, 409);
    console.error('[client/final-review] Failed to submit review', error);
    return jsonResponse({ message: 'Unable to submit the final review right now.' }, 500);
  }
}