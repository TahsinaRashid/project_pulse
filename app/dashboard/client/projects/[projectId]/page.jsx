"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import ClientShell from "../../ClientShell";
import { Skeleton, Spinner, Toast } from "../../../../components/UiEffects";
import { HealthBadge, ProgressBar, StepperPlain } from "../../../../components/DashboardPrimitives";
import { DELIVERY_STATUS, normalizeDeliveryStatus } from "../../../../../lib/deliveryStatus";

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not set"
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function ProjectSkeleton() {
  return (
    <div aria-label="Loading project" className="space-y-6">
      <Skeleton className="h-48 rounded-3xl ring-1 ring-[#e2e7dd]" />
      <Skeleton className="h-72 rounded-2xl ring-1 ring-[#e2e7dd]" />
      <Skeleton className="h-72 rounded-2xl ring-1 ring-[#e2e7dd]" />
    </div>
  );
}

function RatingControl({ label, value, onChange }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-[#42574a]">{label} <span className="text-rose-600">*</span></legend>
      <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((rating) => (
          <label key={rating} className="relative grid size-11 cursor-pointer place-items-center rounded-lg hover:bg-[#f3f5ef]">
            <input className="peer sr-only" type="radio" name={label} value={rating} checked={Number(value) === rating} onChange={() => onChange(String(rating))} required />
            <span aria-hidden="true" className={`text-2xl leading-none transition ${Number(value) >= rating ? "text-[#d88a55]" : "text-[#cbd3c9]"}`}>★</span>
            <span className="sr-only">{rating} out of 5</span>
            <span className="absolute inset-0 rounded-lg ring-0 peer-focus-visible:ring-2 peer-focus-visible:ring-[#527b5a]" />
          </label>
        ))}
        <span className="self-center pl-2 text-xs text-[#87938a]">Choose 1 to 5 stars</span>
      </div>
    </fieldset>
  );
}

function SubmittedFeedback({ feedback }) {
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
      <p className="font-semibold text-emerald-900">This week’s feedback is submitted</p>
      <p className="mt-1 text-xs text-emerald-800">Submitted {formatDateTime(feedback.createdAt || feedback.weekStartDate)}</p>
      {feedback.comments && <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[#526458]">{feedback.comments}</p>}
      {feedback.issueFlagged && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Issue flagged</p>
          <p className="mt-1 leading-6">{feedback.issueDescription || "An issue was flagged."}</p>
        </div>
      )}
    </div>
  );
}

function FinalReviewSummary({ review, accepted }) {
  return (
    <section className="rounded-2xl border border-[#cfe0ce] bg-[#f1f6ef] p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-[#203a2d]">{accepted ? "Thank you for accepting your project" : "Your final review is recorded"}</h2>
      {accepted &&       <p className="mt-1 text-sm leading-6 text-[#526458]">Your project is complete. Thank you for sharing your feedback.</p>}
      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#354a3c]">{review.feedback}</p>
      <div className="mt-4 grid gap-2 border-t border-[#dce5d9] pt-3 text-sm text-[#526458] sm:grid-cols-3">
        <p>Overall: <span className="font-semibold">{review.overallRating} / 5</span></p>
        <p>Quality: <span className="font-semibold">{review.qualityRating} / 5</span></p>
        <p>Communication: <span className="font-semibold">{review.communicationRating} / 5</span></p>
      </div>
      <p className="mt-3 text-sm font-medium text-[#526458]">Decision: {review.decision === "Accept the project" ? "Accept project" : review.decision}</p>
      {review.revisionReason && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-rose-50 p-3 text-sm text-rose-800"><span className="font-semibold">Revision reason: </span>{review.revisionReason}</p>}
    </section>
  );
}

export default function ClientProjectPage() {
  const { projectId } = useParams();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({
    satisfactionRating: "3",
    communicationRating: "3",
    comments: "",
    issueFlagged: false,
    issueDescription: "",
  });
  const [finalReview, setFinalReview] = useState({ overallRating: "5", qualityRating: "5", communicationRating: "5", feedback: "", decision: "Accept project", revisionReason: "" });
  const [submittingFinalReview, setSubmittingFinalReview] = useState(false);
  const [showDeliveryCredentials, setShowDeliveryCredentials] = useState(false);

  const loadProject = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch(`/api/client/projects/${projectId}`, { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load this project.");
      setData(result);
    } catch (loadError) {
      setError(loadError.message || "Unable to load this project.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [projectId, router]);

  useEffect(() => {
    const timer = setTimeout(() => loadProject(true), 0);
    return () => clearTimeout(timer);
  }, [loadProject]);

  async function submitFeedback(event) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    setSubmitting(true);
    try {
      const response = await fetch(`/api/client/projects/${projectId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...feedback,
          satisfactionRating: Number(feedback.satisfactionRating),
          communicationRating: Number(feedback.communicationRating),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to submit your feedback.");
      setNotice("Your feedback was submitted successfully. Thank you for sharing your perspective.");
      setFeedback({ satisfactionRating: "3", communicationRating: "3", comments: "", issueFlagged: false, issueDescription: "" });
      await loadProject();
    } catch (submitError) {
      setActionError(submitError.message || "Unable to submit your feedback.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitFinalReview(event) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    setSubmittingFinalReview(true);
    try {
      const response = await fetch(`/api/client/projects/${projectId}/final-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...finalReview,
          overallRating: Number(finalReview.overallRating),
          qualityRating: Number(finalReview.qualityRating),
          communicationRating: Number(finalReview.communicationRating),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to submit your final review.");
      setNotice(result.message || "Final review submitted.");
      await loadProject();
    } catch (reviewError) {
      setActionError(reviewError.message || "Unable to submit your final review.");
    } finally {
      setSubmittingFinalReview(false);
    }
  }

  async function copyCredential(value, label) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Copy is not available in this browser.");
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copied.`);
    } catch (copyError) {
      setActionError(copyError.message || `Unable to copy ${label.toLowerCase()}.`);
    }
  }

  const project = data?.project;
  const deliveryStatus = normalizeDeliveryStatus(project?.deliveryStatus);

  return (
    <ClientShell>
      <main className="mx-auto max-w-6xl px-5 py-7 font-sans sm:px-8 sm:py-9">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link href="/dashboard/client" className="text-sm font-semibold text-[#52735c] hover:text-[#214b3a]">← Back to your projects</Link>
          <button type="button" onClick={() => loadProject()} disabled={refreshing} className="rounded-full border border-[#cbd6c9] bg-white px-4 py-2 text-sm font-semibold text-[#365541] transition hover:bg-[#f7f7f2] disabled:cursor-wait disabled:opacity-60">
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{error}</span>
            <button type="button" onClick={() => loadProject(true)} className="font-semibold underline">Retry</button>
          </div>
        )}
        <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
        {actionError && <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}

        {loading ? <ProjectSkeleton /> : project ? (
          <>
            <section className="mb-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div className="max-w-3xl">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#66816d]">Client project workspace</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <h1 className="text-2xl font-bold tracking-tight text-[#203a2d] sm:text-3xl">{project.name}</h1>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">{deliveryStatus === DELIVERY_STATUS.HANDED_OVER ? "Delivered for your review" : deliveryStatus === DELIVERY_STATUS.CLIENT_ACCEPTED ? "Accepted" : deliveryStatus === DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT ? "Revision requested" : deliveryStatus === DELIVERY_STATUS.CHANGES_REQUESTED ? "Your team is updating the project" : "In progress"}</span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-[#68756b]">{project.description || "No project description provided."}</p>
                </div>
                <div className="min-w-36 rounded-2xl bg-[#f3f5ef] px-5 py-4 text-center">
                  <HealthBadge score={project.healthScore} status={project.status} friendly />
                </div>
              </div>
              <div className="mt-6 grid gap-4 border-t border-[#edf0e9] pt-5 sm:grid-cols-2">
                <div><p className="text-xs font-semibold uppercase tracking-wide text-[#849087]">Timeline</p><p className="mt-1 text-sm font-medium text-[#42574a]">{formatDate(project.startDate)} <span className="text-[#9ba49c]">to</span> {formatDate(project.endDate)}</p></div>
                <div><p className="text-xs font-semibold uppercase tracking-wide text-[#849087]">This week’s feedback</p><p className={`mt-1 text-sm font-semibold ${data.weekFeedback ? "text-emerald-700" : "text-amber-700"}`}>{data.weekFeedback ? "Submitted" : "Pending"}</p></div>
              </div>
            </section>

            <div className="mb-6 space-y-5">
              <section className="rounded-2xl border border-[#e2e7dd] bg-white p-5 shadow-sm sm:p-6"><ProgressBar value={project.progressPercent} label="Overall SDLC progress" large /><StepperPlain phases={project.phases || []} progressPercent={project.progressPercent || 0} /></section>
              {data.deliveryPackage && (
                <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6">
                  <h2 className="text-lg font-semibold text-emerald-950">Your project is delivered</h2>
                  <p className="mt-1 text-sm leading-6 text-emerald-900">Your project is ready. Here are the website and sign-in details.</p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <a href={data.deliveryPackage.liveUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c]">Open your website</a>
                    <a href={data.deliveryPackage.githubUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[#b8cdb8] bg-white px-4 py-2.5 text-sm font-semibold text-[#315d3b] hover:bg-[#f7faf5]">View source code</a>
                  </div>
                  {data.deliveryPackage.loginUrlOrNote && <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[#354a3c]"><span className="font-semibold">Sign-in help: </span>{data.deliveryPackage.loginUrlOrNote}</p>}
                  {data.deliveryPackage.credentialsStatus === "ok" ? <div className="mt-4 rounded-xl border border-emerald-200 bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[#203a2d]">Admin sign-in details</h3><button type="button" onClick={() => setShowDeliveryCredentials((visible) => !visible)} className="rounded-lg border border-[#d7dfd4] px-3 py-1.5 text-xs font-semibold text-[#365541]">{showDeliveryCredentials ? "Hide details" : "Show details"}</button></div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="block text-sm font-medium text-[#42574a]">Admin email or username<div className="mt-1 flex gap-2"><input readOnly value={showDeliveryCredentials ? data.deliveryPackage.adminUsername : "••••••••"} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2" /><button type="button" onClick={() => copyCredential(data.deliveryPackage.adminUsername, "Admin username")} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold">Copy</button></div></label>
                      <label className="block text-sm font-medium text-[#42574a]">Admin password<div className="mt-1 flex gap-2"><input readOnly type={showDeliveryCredentials ? "text" : "password"} value={data.deliveryPackage.adminPassword} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2" /><button type="button" onClick={() => copyCredential(data.deliveryPackage.adminPassword, "Admin password")} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold">Copy</button></div></label>
                    </div>
                    <p className="mt-3 text-xs leading-5 text-[#718074]">Please change this password after your first login.</p>
                  </div> : <p role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">{data.deliveryPackage.credentialsMessage || "Your sign-in details could not be read. Please contact the project team."}</p>}
                  <p className="mt-2 text-sm font-semibold text-emerald-950">Message from your project team</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-emerald-900">{project.handoverMessage || "The project team has handed over your completed project."}</p>
                </section>
              )}
              {deliveryStatus === DELIVERY_STATUS.HANDED_OVER && (
                <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6">
                  {data.finalReview && <FinalReviewSummary review={data.finalReview} accepted={data.finalReview.decision.startsWith("Accept")} />}
                  {data.finalReview?.cycle !== project.deliveryCycle && (
                    <form onSubmit={submitFinalReview} className="space-y-4 rounded-xl border border-emerald-200 bg-white p-4 sm:p-5">
                      <h3 className="font-semibold text-[#203a2d]">Final review</h3>
                      <div className="space-y-3"><RatingControl label="Overall rating" value={finalReview.overallRating} onChange={(value) => setFinalReview((current) => ({ ...current, overallRating: value }))} /><RatingControl label="Quality" value={finalReview.qualityRating} onChange={(value) => setFinalReview((current) => ({ ...current, qualityRating: value }))} /><RatingControl label="Communication" value={finalReview.communicationRating} onChange={(value) => setFinalReview((current) => ({ ...current, communicationRating: value }))} /></div>
                      <label className="block text-sm font-semibold text-[#42574a]">Written feedback<textarea required minLength={10} maxLength={4000} rows={4} value={finalReview.feedback} onChange={(event) => setFinalReview((current) => ({ ...current, feedback: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6" placeholder="Share your final assessment (10–4000 characters)" /></label>
                      <label className="block text-sm font-semibold text-[#42574a]">Decision<select value={finalReview.decision} onChange={(event) => setFinalReview((current) => ({ ...current, decision: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5"><option>Accept project</option><option>Request revision</option></select></label>
                      {finalReview.decision === "Request revision" && <label className="block text-sm font-semibold text-[#42574a]">Revision reason<textarea required minLength={5} maxLength={2000} rows={3} value={finalReview.revisionReason} onChange={(event) => setFinalReview((current) => ({ ...current, revisionReason: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" /></label>}
                      <button type="submit" disabled={submittingFinalReview} className="inline-flex items-center gap-2 rounded-xl bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">{submittingFinalReview && <Spinner label="Submitting final review" />}{submittingFinalReview ? "Submitting…" : "Submit final review"}</button>
                    </form>
                  )}
                </section>
              )}
              {data.finalReview && deliveryStatus !== DELIVERY_STATUS.HANDED_OVER && (
                <FinalReviewSummary review={data.finalReview} accepted={deliveryStatus === DELIVERY_STATUS.CLIENT_ACCEPTED} />
              )}
            </div>

            <div className="space-y-5">
              <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] sm:p-6">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold text-[#203a2d]">Weekly feedback</h2>
                  <p className="mt-1 text-sm leading-6 text-[#718074]">Share one update for this project each week.</p>
                </div>
                {data.weekFeedback ? <SubmittedFeedback feedback={data.weekFeedback} /> : (
                  <form onSubmit={submitFeedback} className="space-y-5">
                    <RatingControl label="Overall satisfaction" value={feedback.satisfactionRating} onChange={(value) => setFeedback((current) => ({ ...current, satisfactionRating: value }))} />
                    <RatingControl label="Communication clarity" value={feedback.communicationRating} onChange={(value) => setFeedback((current) => ({ ...current, communicationRating: value }))} />
                    <label className="block text-sm font-semibold text-[#42574a]">
                      Comments <span className="font-normal text-[#87938a]">(optional)</span>
                      <textarea rows={4} maxLength={2000} value={feedback.comments} onChange={(event) => setFeedback((current) => ({ ...current, comments: event.target.value }))} className="mt-2 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 text-[#20342b] outline-none transition focus:border-[#66816d] focus:bg-white" placeholder="Share any additional thoughts with your team." />
                    </label>
                    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e2e7dd] bg-[#fbfcf9] p-3.5">
                      <input type="checkbox" checked={feedback.issueFlagged} onChange={(event) => setFeedback((current) => ({ ...current, issueFlagged: event.target.checked }))} className="mt-0.5 size-4 accent-[#214b3a]" />
                      <span><span className="block text-sm font-semibold text-[#42574a]">Flag an issue</span><span className="mt-0.5 block text-xs leading-5 text-[#718074]">Let your team know if something needs attention.</span></span>
                    </label>
                    {feedback.issueFlagged && (
                      <label className="block text-sm font-semibold text-[#42574a]">
                        Issue description <span className="text-rose-600">*</span>
                        <textarea required minLength={5} maxLength={500} rows={3} value={feedback.issueDescription} onChange={(event) => setFeedback((current) => ({ ...current, issueDescription: event.target.value }))} className="mt-2 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 text-[#20342b] outline-none transition focus:border-[#66816d] focus:bg-white" placeholder="Briefly describe the issue (5–500 characters)." />
                      </label>
                    )}
                    <button type="submit" disabled={submitting} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#214b3a] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#18392c] disabled:cursor-not-allowed disabled:opacity-60">
                      {submitting && <Spinner label="Submitting feedback" />}
                      {submitting ? "Submitting feedback…" : "Submit weekly feedback"}
                    </button>
                  </form>
                )}
              </section>

            </div>
          </>
        ) : null}
      </main>
    </ClientShell>
  );
}
