"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";
import SdlcProgress from "../../components/SdlcProgress";
import { DELIVERY_STATUS, normalizeDeliveryStatus } from "../../../lib/deliveryStatus";

function formatReviewDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function DeliveryReviewPanel({ project, onRefresh, opened = false, onClose }) {
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastAction, setLastAction] = useState("");
  const [loadingPackage, setLoadingPackage] = useState(false);
  const [packageLoaded, setPackageLoaded] = useState(false);
  const [deliveryPackage, setDeliveryPackage] = useState(null);
  const [reviewData, setReviewData] = useState(null);
  const [showCredentials, setShowCredentials] = useState(false);
  const projectId = String(project._id ?? project.id ?? "");
  const status = normalizeDeliveryStatus(project.deliveryStatus);
  const reviews = reviewData?.reviews || (project.finalReview ? [project.finalReview] : []);
  const review = reviews[0];
  const isPending = [DELIVERY_STATUS.SUBMITTED_TO_ADMIN, DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT].includes(status);
  const isSubmitted = status === DELIVERY_STATUS.SUBMITTED_TO_ADMIN;

  const loadPackage = useCallback(async () => {
    setLoadingPackage(true);
    setPackageLoaded(false);
    setError("");
    setLastAction("");
    setShowCredentials(false);
    try {
      const response = await fetch(`/api/admin/projects/${projectId}/delivery`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load the delivery package.");
      setDeliveryPackage(result.deliveryPackage || null);
      setReviewData(result);
      setPackageLoaded(true);
    } catch (loadError) {
      setError(loadError.message || "Unable to load the delivery package.");
      setPackageLoaded(true);
    } finally {
      setLoadingPackage(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!opened) return undefined;
    const timer = window.setTimeout(() => {
      void loadPackage();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [opened, loadPackage]);

  useEffect(() => {
    if (!opened) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose?.();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [opened, onClose, saving]);

  async function act(action) {
    if (action === "Approve and hand over" && !window.confirm("Hand this project over to the client now? They will be able to access the delivery package.")) return;
    setLastAction(action);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/projects/${projectId}/delivery`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, message }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update delivery.");
      setNotice(result.message || "Delivery updated.");
      setMessage("");
      setDeliveryPackage(null);
      setReviewData(null);
      await onRefresh();
    } catch (actionError) {
      setError(actionError.message || "Unable to update delivery.");
    } finally {
      setSaving(false);
    }
  }

  async function copyCredential(value, label) {
    setLastAction("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Copy is not available in this browser.");
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copied.`);
    } catch (copyError) {
      setError(copyError.message || `Unable to copy ${label.toLowerCase()}.`);
    }
  }

  if (!opened || typeof document === "undefined") return null;

  const credentialsStatus = reviewData?.credentialsStatus || "unreadable";
  const credentialsNotReadable = credentialsStatus !== "ok";
  const credentialsMessage = credentialsStatus === "key_problem"
    ? "The server encryption key is missing or invalid. Check DELIVERY_ENCRYPTION_KEY in the environment settings."
    : "Credentials could not be read. Ask the employee to resubmit, or request changes.";
  const showSkeleton = loadingPackage || (!packageLoaded && !error);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-[#17281e]/55 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delivery-review-title"
        className="delivery-review-fade mx-auto my-2 max-h-[calc(100dvh-1rem)] w-full max-w-3xl overflow-y-auto rounded-2xl bg-[#fbfcf9] shadow-2xl ring-1 ring-black/10 sm:my-4"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[#e2e7dd] bg-[#fbfcf9]/95 px-5 py-4 backdrop-blur sm:px-7">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Admin delivery review</p>
            <h2 id="delivery-review-title" className="mt-1 truncate text-xl font-semibold text-[#203a2d]">{project.name}</h2>
            <p className="mt-1 text-sm text-[#718074]">{status} · Submitted {formatReviewDate(project.deliverySubmittedAt)}</p>
          </div>
          <button type="button" aria-label="Close delivery review" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-lg border border-[#d7dfd4] text-lg text-[#526458] hover:bg-white">×</button>
        </div>

        <div className="space-y-5 px-5 py-5 sm:px-7 sm:py-6">
          {showSkeleton && <div aria-label="Loading delivery review" className="space-y-3"><Skeleton className="h-7" /><Skeleton className="h-20" /><Skeleton className="h-36" /></div>}

          {!showSkeleton && !error && deliveryPackage && <>
            <div className="flex flex-wrap gap-3">
              <a href={deliveryPackage.githubUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[#cbd6c9] bg-white px-3 py-2 text-sm font-semibold text-[#315d3b] underline">Open GitHub repository</a>
              <a href={deliveryPackage.liveUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[#cbd6c9] bg-white px-3 py-2 text-sm font-semibold text-[#315d3b] underline">Open live website</a>
            </div>

            {deliveryPackage.loginUrlOrNote && <p className="break-all text-sm leading-6 text-[#354a3c]"><span className="font-semibold">Login link or note: </span>{deliveryPackage.loginUrlOrNote}</p>}
            <section className="rounded-xl border border-[#e2e7dd] bg-white p-4">
              <h3 className="font-semibold text-[#203a2d]">Admin login credentials</h3>
              {credentialsNotReadable
                ? <div role="status" className="mt-2 space-y-1 text-sm text-amber-900"><p>Credentials could not be read. Ask the employee to resubmit, or request changes.</p>{credentialsStatus === "key_problem" && <p>{credentialsMessage}</p>}</div>
                : <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-[#42574a]">Admin email or username<div className="mt-1 flex gap-2"><input readOnly value={showCredentials ? deliveryPackage.adminUsername : "••••••••"} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2" /><button type="button" disabled={saving} onClick={() => setShowCredentials((value) => !value)} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold disabled:opacity-50">{showCredentials ? "Hide" : "Show"}</button><button type="button" disabled={saving} onClick={() => copyCredential(deliveryPackage.adminUsername, "Admin username")} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold disabled:opacity-50">Copy</button></div></label>
                  <label className="block text-sm font-medium text-[#42574a]">Admin password<div className="mt-1 flex gap-2"><input readOnly type={showCredentials ? "text" : "password"} value={deliveryPackage.adminPassword} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2" /><button type="button" disabled={saving} onClick={() => setShowCredentials((value) => !value)} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold disabled:opacity-50">{showCredentials ? "Hide" : "Show"}</button><button type="button" disabled={saving} onClick={() => copyCredential(deliveryPackage.adminPassword, "Admin password")} className="rounded-lg border border-[#d7dfd4] px-3 text-xs font-semibold disabled:opacity-50">Copy</button></div></label>
                </div>}
            </section>

            <section className="rounded-xl border border-[#e2e7dd] bg-white p-4">
              <h3 className="font-semibold text-[#203a2d]">Delivery note</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#354a3c]">{deliveryPackage.deliveryNote || "No delivery note was provided."}</p>
            </section>

            <section className="rounded-xl border border-[#e2e7dd] bg-white p-4">
              <h3 className="mb-3 font-semibold text-[#203a2d]">SDLC progress</h3>
              <SdlcProgress phases={reviewData?.project?.phases || project.phases || []} />
            </section>

            {status === DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT && <section className="rounded-xl border border-rose-200 bg-rose-50 p-4">
              <h3 className="font-semibold text-rose-900">Client revision reason</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-rose-900">{reviewData?.project?.clientRevisionReason || review?.revisionReason || review?.feedback || project.clientRevisionReason || "Revision requested."}</p>
            </section>}
          </>}

          {!showSkeleton && !error && !deliveryPackage && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No delivery package details were saved for this submission. You can still request changes from the project team.</p>}

          {!showSkeleton && isPending && <>
            {isSubmitted && <label className="block text-sm font-semibold text-[#42574a]">Message for employees or client (required)<textarea required maxLength={4000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal leading-6" placeholder="For handover, describe what was built, how to sign in, and what the client should do next." /></label>}
            {!isSubmitted && <label className="block text-sm font-semibold text-[#42574a]">Message to employees <span className="font-normal text-[#718074]">(optional)</span><textarea maxLength={4000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal leading-6" placeholder="Add guidance for the team, or leave blank to forward the client’s reason." /></label>}
            <div className="flex flex-wrap gap-2">
              {isSubmitted
                ? <>
                  <button type="button" disabled={saving || !message.trim() || loadingPackage} onClick={() => act("Request changes")} className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 disabled:opacity-50">{saving && lastAction === "Request changes" && <Spinner label="Sending changes" />}Request changes</button>
                  <button type="button" disabled={saving || !message.trim() || loadingPackage || !deliveryPackage || credentialsNotReadable} onClick={() => act("Approve and hand over")} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">{saving && lastAction === "Approve and hand over" && <Spinner label="Handing over project" />}Approve and hand over to client</button>
                </>
                : <button type="button" disabled={saving || loadingPackage} onClick={() => act("Forward revision to employees")} className="inline-flex items-center gap-2 rounded-lg bg-rose-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-900 disabled:opacity-50">{saving && <Spinner label="Forwarding revision" />}Forward revision to employees</button>}
            </div>
          </>}

          {!showSkeleton && !isPending && !error && <p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700">This project is no longer waiting for Admin review.</p>}

          {reviews.length > 0 && <section className="rounded-xl border border-[#e2e7dd] bg-white p-4">
            <h3 className="font-semibold text-[#203a2d]">Client review history</h3>
            <div className="mt-3 space-y-3">{reviews.map((entry) => <article key={entry._id || entry.cycle} className="rounded-lg bg-[#f7f8f5] p-3"><p className="text-xs font-semibold text-[#718074]">Round {entry.cycle} · {formatReviewDate(entry.createdAt)}</p><p className="mt-1 text-xs font-semibold text-[#526458]">Decision: {entry.decision}</p><p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-[#354a3c]">{entry.feedback}</p>{entry.revisionReason && <p className="mt-2 whitespace-pre-wrap text-sm text-rose-700"><span className="font-semibold">Revision reason: </span>{entry.revisionReason}</p>}</article>)}</div>
          </section>}

          {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"><span>{error}</span><button type="button" disabled={loadingPackage || saving} onClick={() => lastAction ? act(lastAction) : loadPackage()} className="font-semibold underline disabled:opacity-50">Retry</button></div>}
          <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
        </div>
      </div>
    </div>,
    document.body
  );
}
