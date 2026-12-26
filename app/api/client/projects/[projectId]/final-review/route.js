const { connect, getCollection, ObjectId } = require('../../../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../../../lib/auth');
const { getAssignedClientProject } = require('../../../../../../lib/client');
const { recalculateProjectHealth } = require('../../../../../../lib/employee');
const Project = require('../../../../../../models/Project');
const ProjectFinalReview = require('../../../../../../models/ProjectFinalReview');
const { z } = require('zod');

const reviewSchema = z.object({
  overallRating: z.number().int().min(1).max(5),
  qualityRating: z.number().int().min(1).max(5),
  communicationRating: z.number().int().min(1).max(5),
  feedback: z.string().trim().min(10).max(4000),
  decision: z.enum(['Accept project', 'Accept the project', 'Request revision']),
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

    await connect();
    const access = await getAssignedClientProject(projectId, user._id);
    if (!access.project) return jsonResponse({ message: access.message }, access.status);
    const project = access.project;
    if (Project.normalizeDeliveryStatus(project.deliveryStatus) !== Project.DELIVERY_STATUS.HANDED_OVER) return jsonResponse({ message: 'This project is not awaiting a final review.' }, 409);

    let body;
    try { body = await req.json(); } catch { return jsonResponse({ message: 'Request body must be valid JSON.' }, 400); }
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid final review.' }, 400);

    const reviewCollection = await getCollection('projectFinalReviews');
    await reviewCollection.createIndex({ projectId: 1, cycle: 1 }, { unique: true, name: 'one_final_review_per_project_delivery_cycle' });
    const cycle = Number(project.deliveryCycle || 1);
    const existing = await ProjectFinalReview.findOne({ projectId: project._id, cycle }).lean();
    if (existing) return jsonResponse({ message: 'A final review has already been submitted for this delivery.' }, 409);

    const now = new Date();
    const review = {
      projectId: project._id,
      clientId: user._id,
      cycle,
      ...parsed.data,
      createdAt: now,
    };
    const accepted = ['Accept project', 'Accept the project'].includes(parsed.data.decision);
    const projectCollection = await getCollection('projects');
    const activityCollection = await getCollection('activities');
    const { client } = await connect();
    const session = client.startSession();
    let insertedReview;
    try {
      await session.withTransaction(async () => {
        const statusUpdate = await projectCollection.updateOne(
          { _id: project._id, deliveryStatus: project.deliveryStatus },
          {
            $set: accepted
              ? { status: 'COMPLETED', deliveryStatus: Project.DELIVERY_STATUS.CLIENT_ACCEPTED, clientAcceptedAt: now, updatedAt: now }
              : { deliveryStatus: Project.DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT, clientRevisionReason: parsed.data.revisionReason, updatedAt: now },
          },
          { session }
        );
        if (!statusUpdate.modifiedCount) {
          const error = new Error('Delivery status changed before the final review was submitted.');
          error.code = 'FINAL_REVIEW_STATUS_CHANGED';
          throw error;
        }
        const inserted = await reviewCollection.insertOne(review, { session });
        insertedReview = { ...review, _id: inserted.insertedId };
        await activityCollection.insertOne({
          projectId: project._id,
          actorId: user._id,
          type: accepted ? 'CLIENT_ACCEPTED' : 'CLIENT_REVISION_REQUESTED',
          description: accepted
            ? 'Client accepted the project after submitting a final review.'
            : 'Client requested a revision after submitting a final review.',
          createdAt: now,
        }, { session });
        if (accepted) {
          await activityCollection.insertOne({
            projectId: project._id,
            actorId: user._id,
            type: 'PROJECT_COMPLETED',
            description: 'Project completed after client acceptance.',
            createdAt: now,
          }, { session });
        }
      });
    } finally {
      await session.endSession();
    }
    const health = await recalculateProjectHealth(project._id, user._id);
    return jsonResponse({ message: accepted ? 'Thank you for accepting the project.' : 'Your revision request was sent to the project team.', review: insertedReview, health }, 201);
  } catch (error) {
    if (error.code === 11000) return jsonResponse({ message: 'A final review has already been submitted for this delivery.' }, 409);
    if (error.code === 'FINAL_REVIEW_STATUS_CHANGED') return jsonResponse({ message: 'The delivery status changed before your review was saved. Refresh and try again.' }, 409);
    console.error('[client/final-review] Failed to submit review', error?.code || error?.name || 'Unknown error');
    return jsonResponse({ message: 'Unable to submit the final review right now.' }, 500);
  }
}