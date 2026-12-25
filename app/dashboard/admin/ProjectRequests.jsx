"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";

const statuses = ["All", "Submitted", "Under Review", "Needs Clarification", "Accepted", "Rejected"];
const phases = ["Requirement Analysis", "Planning", "Design", "Development", "Testing", "Deployment", "Maintenance"];
const priorities = ["Must Have", "Should Have", "Nice to Have"];
const requestStatusStyles = {
  Submitted: "bg-sky-100 text-sky-800",
  "Under Review": "bg-amber-100 text-amber-800",
  "Needs Clarification": "bg-orange-100 text-orange-800",
  Accepted: "bg-emerald-100 text-emerald-800",
  Rejected: "bg-rose-100 text-rose-800",
};
const taskEmpty = () => ({ title: "", description: "", sdlcPhase: "Requirement Analysis", assignedTo: [], priority: "Must Have", dueDate: "", requirementTitle: "" });

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function ProjectRequests({ employees }) {
  const [requests, setRequests] = useState([]);
  const [filter, setFilter] = useState("All");
  const [selectedId, setSelectedId] = useState("");
  const [responseMessage, setResponseMessage] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [employeeIds, setEmployeeIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRequests = useCallback(async (initial = false, nextFilter = filter) => {
    if (initial) setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/project-requests?status=${encodeURIComponent(nextFilter)}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project requests.");
      const nextRequests = result.requests || [];
      setRequests(nextRequests);
      if (selectedId && !nextRequests.some((request) => request._id === selectedId)) setSelectedId("");
    } catch (loadError) {
      setError(loadError.message || "Unable to load project requests.");
    } finally {
      setLoading(false);
    }
  }, [filter, selectedId]);

  useEffect(() => {
    const timer = setTimeout(() => loadRequests(true), 0);
    return () => clearTimeout(timer);
  }, [loadRequests]);

  const selected = requests.find((request) => request._id === selectedId);

  function selectRequest(request) {
    setSelectedId(request._id);
    setResponseMessage(request.adminResponseMessage || "");
    setAdminNotes(request.adminNotes || "");
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate(request.expectedDeadline ? new Date(request.expectedDeadline).toISOString().slice(0, 10) : "");
    setEmployeeIds([]);
    setError("");
    setNotice("");
  }

  async function submitAction(action) {
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = { action, responseMessage, adminNotes };
      if (action === "Accepted") Object.assign(payload, { startDate, endDate, employeeIds });
      const response = await fetch(`/api/admin/project-requests/${selected._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update the request.");
      setNotice(result.message || "Project request updated.");
      await loadRequests(false);
    } catch (actionError) {
      setError(actionError.message || "Unable to update the request.");
    } finally {
      setSaving(false);
    }
  }

  async function saveNotes() {
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/project-requests/${selected._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminNotes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to save internal notes.");
      setNotice("Internal notes saved.");
      await loadRequests(false);
    } catch (saveError) {
      setError(saveError.message || "Unable to save internal notes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Intake</p><h2 className="mt-1 text-xl font-semibold">Project Requests</h2></div>
        <label className="text-sm font-medium text-slate-600">Filter by status<select value={filter} onChange={(event) => { setFilter(event.target.value); setSelectedId(""); loadRequests(true, event.target.value); }} className="ml-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-slate-800">{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
      </div>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadRequests(true)} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)]">
        <div>
          {loading ? <div className="space-y-2"><Skeleton className="h-12 rounded-lg" /><Skeleton className="h-20 rounded-lg" /><Skeleton className="h-20 rounded-lg" /></div> : requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-5 py-10 text-center"><p className="font-semibold text-slate-700">No matching requests</p><p className="mt-1 text-sm text-slate-500">New client submissions will appear here.</p></div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-180 border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3 font-semibold">Client</th><th className="px-3 py-3 font-semibold">Request</th><th className="px-3 py-3 font-semibold">Type</th><th className="px-3 py-3 font-semibold">Deadline</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3 font-semibold">Submitted</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{requests.map((request) => <tr key={request._id} onClick={() => selectRequest(request)} className={`cursor-pointer transition hover:bg-emerald-50/60 ${selectedId === request._id ? "bg-emerald-50" : "bg-white"}`}><td className="px-3 py-3 font-medium text-slate-800">{request.clientInfo?.name || "Unknown client"}</td><td className="px-3 py-3 font-semibold text-slate-800">{request.title}</td><td className="px-3 py-3 text-slate-600">{request.projectType}</td><td className="px-3 py-3 text-slate-600">{formatDate(request.expectedDeadline)}</td><td className="px-3 py-3"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${requestStatusStyles[request.status] || "bg-slate-100 text-slate-700"}`}>{request.status}</span></td><td className="px-3 py-3 text-slate-600">{formatDate(request.createdAt)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>

        {selected ? (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Request details</p><h3 className="mt-1 text-lg font-semibold text-slate-900">{selected.title}</h3><p className="mt-1 text-sm text-slate-500">{selected.clientInfo?.name} · {selected.clientInfo?.email}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${requestStatusStyles[selected.status] || "bg-slate-100 text-slate-700"}`}>{selected.status}</span></div>
            <p className="text-sm leading-6 text-slate-700">{selected.description}</p>
            <div className="grid grid-cols-2 gap-3 text-sm"><div><span className="block text-xs text-slate-500">Deadline</span><span className="font-medium text-slate-800">{formatDate(selected.expectedDeadline)}</span></div><div><span className="block text-xs text-slate-500">Budget range</span><span className="font-medium text-slate-800">{selected.budgetRange || "Not provided"}</span></div></div>
            <div><p className="mb-2 text-sm font-semibold text-slate-800">Requirements</p><div className="max-h-52 space-y-2 overflow-y-auto">{(selected.requirements || []).map((requirement, index) => <article key={`${requirement.title}-${index}`} className="rounded-lg border border-slate-200 bg-white p-3"><div className="flex flex-wrap items-start justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">{requirement.title}</h4><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{requirement.priority}</span></div><p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600">{requirement.details}</p></article>)}</div></div>
            <label className="block text-sm font-medium text-slate-700">Client response message<textarea maxLength={2000} rows={2} value={responseMessage} onChange={(event) => setResponseMessage(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-emerald-600" placeholder="Visible to the client" /></label>
            <label className="block text-sm font-medium text-slate-700">Internal admin notes<textarea maxLength={4000} rows={2} value={adminNotes} onChange={(event) => setAdminNotes(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-emerald-600" placeholder="Only administrators can see this" /></label>
            <button type="button" disabled={saving} onClick={saveNotes} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">{saving ? "Saving…" : "Save internal notes"}</button>
            {!['Accepted', 'Rejected'].includes(selected.status) && <>
              <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Project start date<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label><label className="text-sm font-medium text-slate-700">Project end date<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label></div>
              <fieldset><legend className="mb-2 text-sm font-semibold text-slate-700">Employees to assign on acceptance</legend><div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">{(employees || []).length === 0 ? <p className="px-2 py-1 text-xs text-slate-500">No employees are available.</p> : employees.map((employee) => <label key={employee._id} className="flex items-center gap-2 rounded px-2 py-1 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" checked={employeeIds.includes(employee._id)} onChange={() => setEmployeeIds((current) => current.includes(employee._id) ? current.filter((id) => id !== employee._id) : [...current, employee._id])} />{employee.name}</label>)}</div></fieldset>
              <div className="grid gap-2 sm:grid-cols-2"><button type="button" disabled={saving} onClick={() => submitAction("Under Review")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">Mark under review</button><button type="button" disabled={saving || !responseMessage.trim()} onClick={() => submitAction("Needs Clarification")} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 disabled:opacity-50">{saving && <Spinner label="Updating request" />}Ask for clarification</button><button type="button" disabled={saving || !responseMessage.trim()} onClick={() => submitAction("Rejected")} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800 disabled:opacity-50">Reject with reason</button><button type="button" disabled={saving || !startDate || !endDate} onClick={() => submitAction("Accepted")} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{saving ? "Working…" : "Accept and create project"}</button></div>
            </>}
          </div>
        ) : <div className="grid min-h-52 place-items-center rounded-xl border border-dashed border-slate-300 px-5 text-center text-sm text-slate-500">Select a request to review its details and requirements.</div>}
      </div>
    </section>
  );
}

export function ProjectTaskManager({ project, employees }) {
  const [expanded, setExpanded] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(taskEmpty);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/projects/${project._id}/tasks`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project tasks.");
      setData(result);
    } catch (loadError) {
      setError(loadError.message || "Unable to load project tasks.");
    } finally {
      setLoading(false);
    }
  }, [project._id]);

  async function createTask(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/projects/${project._id}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to create task.");
      setForm(taskEmpty());
      setNotice("Task created and added to the project activity.");
      await loadTasks();
    } catch (createError) {
      setError(createError.message || "Unable to create task.");
    } finally {
      setSaving(false);
    }
  }

  function toggleEmployee(id) {
    setForm((current) => ({ ...current, assignedTo: current.assignedTo.includes(id) ? current.assignedTo.filter((item) => item !== id) : [...current.assignedTo, id] }));
  }

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <button type="button" aria-expanded={expanded} onClick={() => { const nextExpanded = !expanded; setExpanded(nextExpanded); if (nextExpanded) loadTasks(); }} className="text-sm font-semibold text-emerald-800 hover:text-emerald-950">{expanded ? "Hide tasks and requirements" : "Manage tasks and client requirements"}</button>
      {expanded && <div className="mt-4 grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div><h4 className="text-sm font-semibold text-slate-800">Client requirements</h4>{data?.requirements?.length ? <div className="mt-2 space-y-2">{data.requirements.map((requirement, index) => <div key={`${requirement.title}-${index}`} className="rounded-lg bg-slate-50 p-3"><div className="flex justify-between gap-2 text-sm font-medium text-slate-800"><span>{requirement.title}</span><span className="text-xs text-slate-500">{requirement.priority}</span></div><p className="mt-1 text-sm leading-5 text-slate-600">{requirement.details}</p></div>)}</div> : <p className="mt-2 text-sm text-slate-500">No linked client request requirements.</p>}</div>
          <div><h4 className="text-sm font-semibold text-slate-800">Project tasks</h4>{loading ? <Skeleton className="mt-2 h-24 rounded-lg" /> : data?.tasks?.length ? <div className="mt-2 space-y-2">{data.tasks.map((task) => <article key={task._id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><h5 className="text-sm font-semibold text-slate-800">{task.title}</h5><span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{task.status}</span></div><p className="mt-1 text-xs text-slate-500">{task.sdlcPhase} · {task.priority} · Due {formatDate(task.dueDate)}</p>{task.sourceRequirementTitle && <p className="mt-1 text-xs font-medium text-emerald-700">Requirement: {task.sourceRequirementTitle}</p>}<p className="mt-2 text-sm leading-5 text-slate-600">{task.description}</p><p className="mt-2 text-xs text-slate-500">Assigned: {task.assignees?.map((employee) => employee.name).join(", ") || "—"}</p></article>)}</div> : !loading && <p className="mt-2 text-sm text-slate-500">No tasks created yet.</p>}</div>
        </div>
        <form onSubmit={createTask} className="space-y-3 rounded-xl bg-slate-50 p-4">
          <h4 className="text-sm font-semibold text-slate-800">Brief a new task</h4>
          <label className="block text-sm font-medium text-slate-700">Task title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" /></label>
          <label className="block text-sm font-medium text-slate-700">Instructions for employees<textarea required maxLength={4000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" /></label>
          <label className="block text-sm font-medium text-slate-700">Based on client requirement<select value={form.requirementTitle} onChange={(event) => setForm({ ...form, requirementTitle: event.target.value, title: form.title || event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"><option value="">Optional</option>{(data?.requirements || []).map((requirement, index) => <option key={`${requirement.title}-${index}`}>{requirement.title}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">SDLC phase<select value={form.sdlcPhase} onChange={(event) => setForm({ ...form, sdlcPhase: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">{phases.map((phase) => <option key={phase}>{phase}</option>)}</select></label><label className="text-sm font-medium text-slate-700">Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">{priorities.map((priority) => <option key={priority}>{priority}</option>)}</select></label></div>
          <label className="block text-sm font-medium text-slate-700">Due date<input required type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
          <fieldset><legend className="mb-1 text-sm font-medium text-slate-700">Assign project employees</legend><div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">{(project.employees || []).length === 0 ? <p className="text-xs text-slate-500">Assign employees to this project first.</p> : (project.employees || []).map((employee) => <label key={employee._id} className="flex items-center gap-2 px-1 py-1 text-sm text-slate-700"><input type="checkbox" checked={form.assignedTo.includes(employee._id)} onChange={() => toggleEmployee(employee._id)} />{employee.name}</label>)}</div></fieldset>
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}<button type="button" onClick={loadTasks} className="ml-2 font-semibold underline">Retry</button></p>}{notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
          <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
          <button type="submit" disabled={saving || !form.assignedTo.length} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{saving && <Spinner label="Creating task" />}{saving ? "Creating…" : "Create task"}</button>
        </form>
      </div>}
    </div>
  );
}