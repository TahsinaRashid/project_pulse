"use client";

import { useState } from "react";
import { Spinner, Toast } from "../../components/UiEffects";

export default function DeliveryReviewPanel({ project, onRefresh }) {
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastAction, setLastAction] = useState("");
  const status = project.deliveryStatus || "In Progress";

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

  return (
    <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">Delivery and final review</h4><span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">{status}</span></div>
      {status === "Submitted to Admin" && <>
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Employee delivery note</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{project.deliveryNote || "No delivery note provided."}</p><p className="mt-3 text-xs text-emerald-800">Weighted SDLC progress: {project.progressPercent ?? 0}%</p></div>
        <label className="mt-3 block text-sm font-medium text-slate-700">Review message<textarea maxLength={4000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" placeholder="Required for a change request or handover" /></label>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saving || !message.trim()} onClick={() => act("Request changes")} className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 disabled:opacity-50">{saving && <Spinner label="Sending changes" />}Request changes</button><button type="button" disabled={saving || !message.trim()} onClick={() => act("Approve and hand over")} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{saving && <Spinner label="Handing over project" />}Approve and hand over to client</button></div>
      </>}
      {status === "Changes Requested" && project.deliveryFeedback && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><span className="font-semibold">Sent to employees: </span>{project.deliveryFeedback}</p>}
      {status === "Approved and Handed Over" && project.handoverMessage && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><span className="font-semibold">Client handover message: </span>{project.handoverMessage}</p>}
      {status === "Revision Requested by Client" && <>
        <p className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-900"><span className="font-semibold">Client revision reason: </span>{project.finalReview?.revisionReason || project.finalReview?.feedback || "Revision requested."}</p>
        <button type="button" disabled={saving} onClick={() => act("Reopen after client revision")} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{saving && <Spinner label="Reopening project" />}Reopen project for revision</button>
      </>}
      {project.finalReview && <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3"><p className="text-sm font-semibold text-slate-800">Client final review · cycle {project.finalReview.cycle}</p><p className="mt-1 text-sm text-slate-600">Overall {project.finalReview.overallRating}/5 · Quality {project.finalReview.qualityRating}/5 · Communication {project.finalReview.communicationRating}/5</p><p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-700">{project.finalReview.feedback}</p><p className="mt-2 text-xs font-semibold text-slate-500">{project.finalReview.decision}</p></div>}
      {error && <p role="alert" className="mt-3 flex flex-wrap justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><span>{error}</span><button type="button" disabled={!lastAction || saving} onClick={() => act(lastAction)} className="font-semibold underline disabled:opacity-50">Retry</button></p>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
    </section>
  );
}