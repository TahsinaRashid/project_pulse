"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";

const projectTypes = ["Web Application", "Mobile App", "Desktop Software", "E-commerce", "ERP/Management System", "API/Backend Service", "Data/AI Project", "Other"];
const priorities = ["Must Have", "Should Have", "Nice to Have"];
const statusStyles = {
  Submitted: "bg-sky-100 text-sky-800",
  "Under Review": "bg-amber-100 text-amber-800",
  "Needs Clarification": "bg-orange-100 text-orange-800",
  Accepted: "bg-emerald-100 text-emerald-800",
  Rejected: "bg-rose-100 text-rose-800",
};
const emptyForm = () => ({ title: "", projectType: projectTypes[0], description: "", expectedDeadline: "", budgetRange: "", requirements: [{ title: "", details: "", priority: "Must Have" }] });

function RequestSkeleton() {
  return <div aria-label="Loading project requests" className="space-y-3">{[1, 2].map((item) => <Skeleton key={item} className="h-28 rounded-xl" />)}</div>;
}

export default function ProjectRequests() {
  const [requests, setRequests] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRequests = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/client/project-requests", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project requests.");
      setRequests(result.requests || []);
    } catch (loadError) {
      setError(loadError.message || "Unable to load project requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => loadRequests(true), 0);
    return () => clearTimeout(timer);
  }, [loadRequests]);

  function updateRequirement(index, field, value) {
    setForm((current) => ({
      ...current,
      requirements: current.requirements.map((requirement, itemIndex) => itemIndex === index ? { ...requirement, [field]: value } : requirement),
    }));
  }

  function startEditing(request) {
    setEditingId(request._id);
    setForm({
      title: request.title || "",
      projectType: request.projectType || projectTypes[0],
      description: request.description || "",
      expectedDeadline: request.expectedDeadline ? new Date(request.expectedDeadline).toISOString().slice(0, 10) : "",
      budgetRange: request.budgetRange || "",
      requirements: request.requirements?.length ? request.requirements.map((item) => ({ ...item })) : emptyForm().requirements,
    });
    setNotice("");
  }

  function resetForm() {
    setEditingId("");
    setForm(emptyForm());
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!form.requirements.length || form.requirements.some((item) => !item.title.trim() || !item.details.trim())) {
      setError("Add at least one complete requirement with a title and details.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(editingId ? `/api/client/project-requests/${editingId}` : "/api/client/project-requests", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, requirements: form.requirements.map((item) => ({ ...item, title: item.title.trim(), details: item.details.trim() })) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to save your project request.");
      resetForm();
      setNotice(editingId ? "Project request updated." : "Project request submitted.");
      await loadRequests();
    } catch (saveError) {
      setError(saveError.message || "Unable to save your project request.");
    } finally {
      setSaving(false);
    }
  }

  async function cancelRequest(request) {
    if (!window.confirm("Cancel this project request?")) return;
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/client/project-requests/${request._id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to cancel the request.");
      if (editingId === request._id) resetForm();
      setNotice("Project request cancelled.");
      await loadRequests();
    } catch (cancelError) {
      setError(cancelError.message || "Unable to cancel the request.");
    }
  }

  return (
    <section className="mt-10 border-t border-[#e2e7dd] pt-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-[#203a2d]">My Project Requests</h2>
          <p className="mt-1 text-sm text-[#718074]">Describe the work you would like the team to review.</p>
        </div>
        <span className="text-sm text-[#718074]">{requests.length} {requests.length === 1 ? "request" : "requests"}</span>
      </div>

      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadRequests(true)} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]">
        <div className="space-y-3">
          {loading ? <RequestSkeleton /> : requests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-10 text-center">
              <p className="font-semibold text-[#203a2d]">No project requests yet</p>
              <p className="mt-2 text-sm text-[#718074]">Your submissions and their review updates will appear here.</p>
            </div>
          ) : requests.map((request) => {
            const editable = ["Submitted", "Needs Clarification"].includes(request.status);
            return (
              <article key={request._id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-[#e2e7dd] sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[#203a2d]">{request.title}</h3>
                    <p className="mt-1 text-sm text-[#718074]">{request.projectType} · Deadline {new Date(request.expectedDeadline).toLocaleDateString()}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusStyles[request.status] || "bg-slate-100 text-slate-700"}`}>{request.status}</span>
                </div>
                {request.adminResponseMessage && <div className="mt-4 rounded-lg bg-[#f3f5ef] p-3 text-sm leading-6 text-[#42574a]"><span className="font-semibold">Team response: </span>{request.adminResponseMessage}</div>}
                {request.convertedProject && <p className="mt-3 text-xs font-medium text-emerald-700">Accepted and added to your projects.</p>}
                {editable && <div className="mt-4 flex gap-2 border-t border-[#edf0e9] pt-3"><button type="button" onClick={() => startEditing(request)} className="rounded-lg border border-[#cbd6c9] px-3 py-1.5 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2]">Edit</button><button type="button" onClick={() => cancelRequest(request)} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-rose-700 hover:bg-rose-50">Cancel request</button></div>}
              </article>
            );
          })}
        </div>

        <form onSubmit={submitRequest} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd]">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-[#203a2d]">{editingId ? "Edit request" : "New request"}</h3>{editingId && <button type="button" onClick={resetForm} className="text-sm font-semibold text-[#66816d]">Cancel edit</button>}</div>
          <label className="block text-sm font-medium text-[#42574a]">Project title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal outline-none focus:border-[#66816d] focus:bg-white" /></label>
          <label className="block text-sm font-medium text-[#42574a]">Project type<select value={form.projectType} onChange={(event) => setForm({ ...form, projectType: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 outline-none focus:border-[#66816d] focus:bg-white">{projectTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
          <label className="block text-sm font-medium text-[#42574a]">Description<textarea required maxLength={6000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 outline-none focus:border-[#66816d] focus:bg-white" /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-[#42574a]">Expected deadline<input required type="date" value={form.expectedDeadline} onChange={(event) => setForm({ ...form, expectedDeadline: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 outline-none focus:border-[#66816d] focus:bg-white" /></label>
            <label className="block text-sm font-medium text-[#42574a]">Budget range <span className="font-normal text-[#87938a]">(optional)</span><input maxLength={160} value={form.budgetRange} onChange={(event) => setForm({ ...form, budgetRange: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal outline-none focus:border-[#66816d] focus:bg-white" placeholder="e.g. $5k–$10k" /></label>
          </div>

          <fieldset className="space-y-3 border-t border-[#edf0e9] pt-4">
            <div className="flex items-center justify-between gap-2"><legend className="text-sm font-semibold text-[#42574a]">Requirements <span className="text-rose-600">*</span></legend><button type="button" onClick={() => setForm((current) => ({ ...current, requirements: [...current.requirements, { title: "", details: "", priority: "Must Have" }] }))} className="text-sm font-semibold text-[#52735c] hover:text-[#214b3a]">+ Add item</button></div>
            {form.requirements.map((requirement, index) => (
              <div key={index} className="space-y-2 rounded-xl border border-[#e2e7dd] p-3">
                <div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-wide text-[#849087]">Requirement {index + 1}</span>{form.requirements.length > 1 && <button type="button" aria-label={`Remove requirement ${index + 1}`} onClick={() => setForm((current) => ({ ...current, requirements: current.requirements.filter((_, itemIndex) => itemIndex !== index) }))} className="text-xs font-semibold text-rose-700">Remove</button>}</div>
                <input required maxLength={160} aria-label={`Requirement ${index + 1} title`} value={requirement.title} onChange={(event) => updateRequirement(index, "title", event.target.value)} className="w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d] focus:bg-white" placeholder="Requirement title" />
                <textarea required maxLength={2000} rows={2} aria-label={`Requirement ${index + 1} details`} value={requirement.details} onChange={(event) => updateRequirement(index, "details", event.target.value)} className="w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d] focus:bg-white" placeholder="Details" />
                <select aria-label={`Requirement ${index + 1} priority`} value={requirement.priority} onChange={(event) => updateRequirement(index, "priority", event.target.value)} className="w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d] focus:bg-white">{priorities.map((priority) => <option key={priority}>{priority}</option>)}</select>
              </div>
            ))}
          </fieldset>
          <button type="submit" disabled={saving} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#18392c] disabled:cursor-not-allowed disabled:opacity-60">{saving && <Spinner label="Saving request" />}{saving ? "Saving…" : editingId ? "Save changes" : "Submit request"}</button>
        </form>
      </div>
    </section>
  );
}