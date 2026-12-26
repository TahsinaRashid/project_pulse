"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Skeleton, Spinner } from "../../components/UiEffects";
import { DELIVERY_STATUS, normalizeDeliveryStatus } from "../../../lib/deliveryStatus";

function RatingControl({ projectId, label, value, onChange }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-[#42574a]">{label} <span className="text-rose-600">*</span></legend>
      <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((rating) => (
          <label key={rating} className="relative grid size-11 cursor-pointer place-items-center rounded-lg hover:bg-[#f3f5ef]">
            <input
              className="peer sr-only"
              type="radio"
              name={`${projectId}-${label}`}
              value={rating}
              checked={Number(value) === rating}
              onChange={() => onChange(String(rating))}
              required
            />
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

function FinalReviewSummary({ review, accepted }) {
  return (
    <section className="rounded-xl border border-[#cfe0ce] bg-[#f1f6ef] p-4">
      <h3 className="font-semibold text-[#203a2d]">{accepted ? "Thank you for accepting your project" : "Your final review is recorded"}</h3>
      {accepted && <p className="mt-1 text-sm leading-6 text-[#526458]">Your project is complete. Thank you for sharing your feedback.</p>}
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

export default function ClientDeliveryPanel({ project, onRefresh }) {
  const router = useRouter();
  const [deliveryPackage, setDeliveryPackage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCredentials, setShowCredentials] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedReview, setSubmittedReview] = useState(null);
  const [review, setReview] = useState({
    overallRating: "5",
    qualityRating: "5",
    communicationRating: "5",
    feedback: "",
    decision: "Accept project",
    revisionReason: "",
  });

  const loadDelivery = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/client/projects/${project._id}/delivery`, { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load delivery details.");
      setDeliveryPackage(result.deliveryPackage);
    } catch (loadError) {
      setError(loadError.message || "Unable to load delivery details.");
    } finally {
      setLoading(false);
    }
  }, [project._id, router]);

  useEffect(() => {
    const timer = setTimeout(loadDelivery, 0);
    return () => clearTimeout(timer);
  }, [loadDelivery]);

  async function copyCredential(value, label) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Copy is not available here.");
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copied.`);
    } catch (copyError) {
      setActionError(copyError.message || `Unable to copy ${label.toLowerCase()}.`);
    }
  }

  async function submitReview(event) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    setSubmitting(true);
    try {
      const response = await fetch(`/api/client/projects/${project._id}/final-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...review,
          overallRating: Number(review.overallRating),
          qualityRating: Number(review.qualityRating),
          communicationRating: Number(review.communicationRating),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to submit your final review.");
      setSubmittedReview(result.review);
      setNotice(result.message || "Your final review was submitted.");
      await onRefresh();
    } catch (submitError) {
      setActionError(submitError.message || "Unable to submit your final review.");
    } finally {
      setSubmitting(false);
    }
  }

  const deliveryStatus = normalizeDeliveryStatus(project.deliveryStatus);
  const cycle = Number(project.deliveryCycle || 1);
  const currentReview = submittedReview?.cycle === cycle
    ? submittedReview
    : project.finalReview?.cycle === cycle ? project.finalReview : null;
  const canReview = deliveryStatus === DELIVERY_STATUS.HANDED_OVER && !currentReview;
  const accepted = deliveryStatus === DELIVERY_STATUS.CLIENT_ACCEPTED
    || currentReview?.decision?.startsWith("Accept");

  return (
    <div className="space-y-4">
      {loading ? (
        <div aria-label={`Loading delivery details for ${project.name}`} className="space-y-3">
          <Skeleton className="h-56 rounded-2xl ring-1 ring-[#e2e7dd]" />
          {deliveryStatus === DELIVERY_STATUS.HANDED_OVER && <Skeleton className="h-64 rounded-2xl ring-1 ring-[#e2e7dd]" />}
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>{error}</span>
          <button type="button" onClick={loadDelivery} className="font-semibold underline">Retry</button>
        </div>
      ) : deliveryPackage ? (
        <>
          <section className="w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-emerald-950">Your project is delivered</h2>
            <p className="mt-1 text-sm leading-6 text-emerald-900">Your project is ready. Here are the website and sign-in details.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              {deliveryPackage.liveUrl && <a href={deliveryPackage.liveUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c]">Open your website</a>}
              {deliveryPackage.githubUrl && <a href={deliveryPackage.githubUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[#b8cdb8] bg-white px-4 py-2.5 text-sm font-semibold text-[#315d3b] hover:bg-[#f7faf5]">View source code</a>}
              {!deliveryPackage.liveUrl && <p className="text-sm text-emerald-950">Website link not available yet.</p>}
              {!deliveryPackage.githubUrl && <p className="text-sm text-emerald-950">Source code link not available yet.</p>}
            </div>
            {deliveryPackage.loginUrlOrNote && <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[#354a3c]"><span className="font-semibold">Sign-in help: </span>{deliveryPackage.loginUrlOrNote}</p>}
            {deliveryPackage.credentialsStatus === "ok" ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-[#203a2d]">Admin sign-in details</h3>
                  <button type="button" onClick={() => setShowCredentials((visible) => !visible)} className="rounded-lg border border-[#d7dfd4] px-3 py-1.5 text-xs font-semibold text-[#365541]">{showCredentials ? "Hide details" : "Show details"}</button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-[#42574a]">Admin username
                    <span className="mt-1 flex gap-2">
                      <input readOnly type={showCredentials ? "text" : "password"} value={deliveryPackage.adminUsername} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2" />
                      <button type="button" onClick={() => copyCredential(deliveryPackage.adminUsername, "Admin username")} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold">Copy</button>
                    </span>
                  </label>
                  <label className="block text-sm font-medium text-[#42574a]">Admin password
                    <span className="mt-1 flex gap-2">
                      <input readOnly type={showCredentials ? "text" : "password"} value={deliveryPackage.adminPassword} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2" />
                      <button type="button" onClick={() => copyCredential(deliveryPackage.adminPassword, "Admin password")} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold">Copy</button>
                    </span>
                  </label>
                </div>
                <p className="mt-3 text-xs leading-5 text-[#718074]">Please change this password after your first login.</p>
              </div>
            ) : <p role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Please contact the team to receive your login details.</p>}
            <p className="mt-4 text-sm font-semibold text-emerald-950">Message from your project team</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-emerald-900">{deliveryPackage.handoverMessage || "The project team has handed over your completed project."}</p>
          </section>
          {actionError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</p>}
          {notice && <p role="status" className="text-sm font-medium text-[#365541]">{notice}</p>}
          {currentReview && <FinalReviewSummary review={currentReview} accepted={accepted} />}
          {canReview && (
            <form onSubmit={submitReview} className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-lg font-semibold text-[#203a2d]">Final review</h2>
              <div className="space-y-3">
                <RatingControl projectId={project._id} label="Overall rating" value={review.overallRating} onChange={(value) => setReview((current) => ({ ...current, overallRating: value }))} />
                <RatingControl projectId={project._id} label="Quality rating" value={review.qualityRating} onChange={(value) => setReview((current) => ({ ...current, qualityRating: value }))} />
                <RatingControl projectId={project._id} label="Communication rating" value={review.communicationRating} onChange={(value) => setReview((current) => ({ ...current, communicationRating: value }))} />
              </div>
              <label className="block text-sm font-semibold text-[#42574a]">Written feedback
                <textarea required minLength={10} maxLength={4000} rows={4} value={review.feedback} onChange={(event) => setReview((current) => ({ ...current, feedback: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6" placeholder="Share your final assessment." />
              </label>
              <label className="block text-sm font-semibold text-[#42574a]">Decision
                <select value={review.decision} onChange={(event) => setReview((current) => ({ ...current, decision: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5">
                  <option>Accept project</option>
                  <option>Request revision</option>
                </select>
              </label>
              {review.decision === "Request revision" && (
                <label className="block text-sm font-semibold text-[#42574a]">Revision reason
                  <textarea required minLength={5} maxLength={2000} rows={3} value={review.revisionReason} onChange={(event) => setReview((current) => ({ ...current, revisionReason: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" />
                </label>
              )}
              {actionError && <p role="alert" className="text-sm text-rose-800">{actionError}</p>}
              <button type="submit" disabled={submitting} className="inline-flex items-center gap-2 rounded-xl bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">
                {submitting && <Spinner label="Submitting final review" />}
                {submitting ? "Submitting…" : "Submit final review"}
              </button>
            </form>
          )}
        </>
      ) : null}
    </div>
  );
}
