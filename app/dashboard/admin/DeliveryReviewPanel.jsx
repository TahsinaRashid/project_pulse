"use client";

import { useCallback, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";

export default function DeliveryReviewPanel({ project, onRefresh }) {
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastAction, setLastAction] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [loadingPackage, setLoadingPackage] = useState(false);
  const [deliveryPackage, setDeliveryPackage] = useState(null);
  const [showCredentials, setShowCredentials] = useState(false);
  const status = project.deliveryStatus || "In Progress";

  const loadPackage = useCallback(async () => {
    setLoadingPackage(true);
    setError("");
    setLastAction("");
    try {
      const response = await fetch(`/api/admin/projects/${project._id}/delivery`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load the delivery package.");
      setDeliveryPackage(result.deliveryPackage || null);
    } catch (loadError) {
      setError(loadError.message || "Unable to load the delivery package.");
    } finally {
      setLoadingPackage(false);
    }
  }, [project._id]);

  async function act(action) {
    setLastAction(action);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/projects/${project._id}/delivery`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, message }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update delivery.");
      setNotice(result.message || "Delivery updated.");
      setMessage("");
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

  function togglePackage() {
    if (expanded) {
      setExpanded(false);
    } else {
      setExpanded(true);
      loadPackage();
    }
  }

  return (
    <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">Delivery and final review</h4><span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">{status}</span></div>
      {status === "Submitted to Admin" && <>
        <button type="button" onClick={togglePackage} className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100">{expanded ? "Close delivery package" : "Open delivery package"}</button>
        {expanded && <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-white p-3">
          {loadingPackage ? <div aria-label="Loading delivery package" className="space-y-2"><Skeleton className="h-6" /><Skeleton className="h-20" /></div> : deliveryPackage ? <>
            <div className="flex flex-wrap gap-3"><a href={deliveryPackage.githubUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-emerald-800 underline">Open GitHub repository</a><a href={deliveryPackage.liveUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-emerald-800 underline">Open live website</a></div>
            <p className="break-all text-sm text-slate-700"><span className="font-semibold">Login link or note: </span>{deliveryPackage.loginUrlOrNote || "Not provided"}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">Admin email or username<div className="mt-1 flex gap-2"><input readOnly value={showCredentials ? deliveryPackage.adminUsername : "••••••••"} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2" /><button type="button" onClick={() => setShowCredentials((value) => !value)} className="rounded-lg border border-slate-300 px-3 text-xs font-semibold">{showCredentials ? "Hide" : "Show"}</button><button type="button" onClick={() => copyCredential(deliveryPackage.adminUsername, "Admin username")} className="rounded-lg border border-slate-300 px-3 text-xs font-semibold">Copy</button></div></label>
              <label className="block text-sm font-medium text-slate-700">Admin password<div className="mt-1 flex gap-2"><input readOnly type={showCredentials ? "text" : "password"} value={deliveryPackage.adminPassword} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2" /><button type="button" onClick={() => setShowCredentials((value) => !value)} className="rounded-lg border border-slate-300 px-3 text-xs font-semibold">{showCredentials ? "Hide" : "Show"}</button><button type="button" onClick={() => copyCredential(deliveryPackage.adminPassword, "Admin password")} className="rounded-lg border border-slate-300 px-3 text-xs font-semibold">Copy</button></div></label>
            </div>
            <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700"><span className="font-semibold">Delivery note: </span>{deliveryPackage.deliveryNote}</p>
          </> : <p className="text-sm text-slate-600">No delivery package details were saved for this submission.</p>}
        </div>}
        <label className="mt-3 block text-sm font-medium text-slate-700">Review message<textarea maxLength={4000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" placeholder="Required for a change request or handover" /></label>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saving || !message.trim()} onClick={() => act("Request changes")} className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 disabled:opacity-50">{saving && lastAction === "Request changes" && <Spinner label="Sending changes" />}Request changes</button><button type="button" disabled={saving || !message.trim()} onClick={() => act("Approve and hand over")} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{saving && lastAction === "Approve and hand over" && <Spinner label="Handing over project" />}Approve and hand over to client</button></div>
      </>}
      {status === "Changes Requested" && project.deliveryFeedback && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><span className="font-semibold">Sent to employees: </span>{project.deliveryFeedback}</p>}
      {status === "Approved and Handed Over" && project.handoverMessage && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><span className="font-semibold">Client handover message: </span>{project.handoverMessage}</p>}
      {status === "Revision Requested by Client" && <>
        <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-900"><span className="font-semibold">Client revision reason: </span>{project.finalReview?.revisionReason || project.finalReview?.feedback || "Revision requested."}</p>
        <button type="button" disabled={saving} onClick={() => act("Reopen after client revision")} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{saving && <Spinner label="Reopening project" />}Reopen project for revision</button>
      </>}
      {project.finalReview && <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3"><p className="text-sm font-semibold text-slate-800">Client final review</p><p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-700">{project.finalReview.feedback}</p><p className="mt-2 text-xs font-semibold text-slate-500">Decision: {project.finalReview.decision}</p>{project.finalReview.revisionReason && <p className="mt-2 whitespace-pre-wrap text-xs text-rose-700">Revision reason: {project.finalReview.revisionReason}</p>}</div>}
      {error && <p role="alert" className="mt-3 flex flex-wrap justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><span>{error}</span><button type="button" disabled={!lastAction || saving} onClick={() => lastAction ? act(lastAction) : loadPackage()} className="font-semibold underline disabled:opacity-50">Retry</button></p>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
    </section>
  );
}