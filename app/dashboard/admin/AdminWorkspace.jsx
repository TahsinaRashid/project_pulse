"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";
import { HealthBadge, ProgressBar, SectionRow, StatChip, Reveal } from "../../components/DashboardPrimitives";
import SdlcProgress from "../../components/SdlcProgress";
import { PaymentsRow, ProjectRequests, ProjectTaskManager } from "./ProjectRequests";
import DeliveryReviewPanel from "./DeliveryReviewPanel";
import { DELIVERY_STATUS } from "../../../lib/deliveryStatus";

const emptyProject = () => ({ name: "", description: "", clientId: "", employeeIds: [], startDate: "", endDate: "", status: "ON_TRACK" });

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not set" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function initials(name = "") {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "?";
}

function AdminSkeleton() {
  return <div aria-label="Loading Admin dashboard" className="space-y-5"><Skeleton className="h-24" /><Skeleton className="h-28" /><Skeleton className="h-48" />{[1, 2].map((item) => <Skeleton key={item} className="h-64" />)}</div>;
}

export default function AdminWorkspace() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState(null);
  const [users, setUsers] = useState({ clients: [], employees: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [assignmentStep, setAssignmentStep] = useState(1);
  const [editingProjectId, setEditingProjectId] = useState("");
  const [projectForm, setProjectForm] = useState(emptyProject);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [assignmentError, setAssignmentError] = useState("");
  const [savingProject, setSavingProject] = useState(false);
  const [notice, setNotice] = useState("");
  const [reviewProjectId, setReviewProjectId] = useState("");

  const loadWorkspace = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const [dashboardResponse, usersResponse] = await Promise.all([
        fetch("/api/admin/dashboard", { cache: "no-store" }),
        fetch("/api/admin/users", { cache: "no-store" }),
      ]);
      if (dashboardResponse.status === 401 || usersResponse.status === 401) {
        router.replace("/login");
        return;
      }
      const [dashboardData, userData] = await Promise.all([dashboardResponse.json(), usersResponse.json()]);
      if (!dashboardResponse.ok) throw new Error(dashboardData.message || "Unable to load the Admin dashboard.");
      if (!usersResponse.ok) throw new Error(userData.message || "Unable to load the team roster.");
      setDashboard(dashboardData);
      setUsers({ clients: userData.clients || [], employees: userData.employees || [] });
    } catch (loadError) {
      setError(loadError.message || "Unable to load the Admin dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    const timer = setTimeout(() => loadWorkspace(true), 0);
    return () => clearTimeout(timer);
  }, [loadWorkspace]);

  const projects = dashboard?.projects || [];
  const pendingReviewProjects = dashboard?.pendingReviewProjects || [];
  const selectedReviewProject = [...projects, ...pendingReviewProjects]
    .find((project) => String(project._id ?? project.id ?? "") === reviewProjectId);
  const user = dashboard?.user;
  const employeeWorkloads = Object.fromEntries(users.employees.map((employee) => [
    employee._id,
    projects.filter((project) => project.status !== "COMPLETED" && (project.employeeIds || []).some((id) => String(id) === employee._id)).length,
  ]));
  const filteredEmployees = users.employees.filter((employee) => `${employee.name} ${employee.email}`.toLowerCase().includes(employeeSearch.trim().toLowerCase()));
  const onTrackCount = projects.filter((project) => project.computedStatus === "ON_TRACK").length;
  const needsAttentionCount = projects.filter((project) => ["AT_RISK", "CRITICAL"].includes(project.computedStatus)).length;
  const highRiskCount = projects.filter((project) => project.computedStatus === "CRITICAL" || (project.highRiskCount || 0) > 0).length;

  const closeReview = useCallback(() => setReviewProjectId(""), []);

  function openAssignment(project = null) {
    setEditingProjectId(project?._id || "");
    setProjectForm(project ? {
      name: project.name || "",
      description: project.description || "",
      clientId: project.client?._id || project.clientId || "",
      employeeIds: project.employees?.map((employee) => employee._id || employee.id) || project.employeeIds || [],
      startDate: project.startDate ? new Date(project.startDate).toISOString().slice(0, 10) : "",
      endDate: project.endDate ? new Date(project.endDate).toISOString().slice(0, 10) : "",
      status: project.status || "ON_TRACK",
    } : emptyProject());
    setAssignmentStep(project ? 3 : 1);
    setEmployeeSearch("");
    setAssignmentError("");
    setAssignmentOpen(true);
  }

  function closeAssignment() {
    if (savingProject) return;
    setAssignmentOpen(false);
    setAssignmentError("");
  }

  function toggleEmployee(employeeId) {
    setProjectForm((current) => ({
      ...current,
      employeeIds: current.employeeIds.includes(employeeId)
        ? current.employeeIds.filter((id) => id !== employeeId)
        : [...current.employeeIds, employeeId],
    }));
  }

  async function saveProject(event) {
    event.preventDefault();
    setAssignmentError("");
    if (assignmentStep < 3) {
      if (assignmentStep === 1 && !projectForm.name.trim()) {
        setAssignmentError("Add a project name to continue.");
        return;
      }
      if (assignmentStep === 2 && !projectForm.clientId) {
        setAssignmentError("Choose a client to continue.");
        return;
      }
      if (assignmentStep === 2 && projectForm.startDate && projectForm.endDate && projectForm.endDate < projectForm.startDate) {
        setAssignmentError("The target finish date must be on or after the start date.");
        return;
      }
      setAssignmentStep((step) => step + 1);
      return;
    }
    if (!projectForm.name.trim() || !projectForm.clientId) {
      setAssignmentError("Complete the project name and client selection first.");
      return;
    }
    setSavingProject(true);
    try {
      const response = await fetch("/api/admin/projects", {
        method: editingProjectId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...projectForm, id: editingProjectId || undefined }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to save the project assignment.");
      setAssignmentOpen(false);
      setNotice(editingProjectId ? "Project team updated." : "Project assigned successfully.");
      await loadWorkspace();
    } catch (saveError) {
      setAssignmentError(saveError.message || "Unable to save the project assignment.");
    } finally {
      setSavingProject(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  async function refreshDashboard() {
    await loadWorkspace();
  }

  if (loading) return <main className="min-h-screen bg-[#f7f7f2] px-4 py-6 font-sans sm:px-8 sm:py-9"><div className="mx-auto max-w-6xl"><AdminSkeleton /></div></main>;
  if (!user) return null;

  return (
    <main className="min-h-screen bg-[#f7f7f2] px-4 py-5 font-sans text-[#20342b] sm:px-6 sm:py-8 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <header className="mb-2 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Project Pulse · Admin</p><h1 className="mt-1 text-3xl font-semibold text-[#203a2d]">Portfolio overview</h1><p className="mt-1 text-sm text-[#718074]">Keep projects moving and decisions clear.</p></div>
          <div className="flex flex-wrap items-center gap-2"><span className="hidden text-sm font-medium text-[#718074] sm:inline">{user.name}</span><button type="button" onClick={() => loadWorkspace()} disabled={refreshing} className="rounded-lg border border-[#cbd6c9] bg-white px-3 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2] disabled:opacity-60">{refreshing ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={() => openAssignment()} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18392c]"><span aria-hidden="true">＋</span>Assign project</button><button type="button" onClick={handleLogout} className="rounded-lg px-3 py-2 text-sm font-semibold text-[#526458] hover:bg-[#e9ede5]">Log out</button></div>
        </header>
        {error && <div role="alert" className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadWorkspace(true)} className="font-semibold underline">Retry</button></div>}
        <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />

        <SectionRow className="py-5" title="Portfolio at a glance"><div className="flex flex-wrap gap-3" data-reveal-stagger><StatChip label="On track" value={onTrackCount} /><StatChip label="Needs attention" value={needsAttentionCount} tone="amber" /><StatChip label="Missing check-ins" value={dashboard.stats.missingCheckins ?? 0} tone="neutral" /><StatChip label="High-risk projects" value={highRiskCount} tone="rose" /><StatChip label="Pending reviews" value={pendingReviewProjects.length} tone="neutral" /></div></SectionRow>

        <ProjectRequests employees={users.employees} />
        <PaymentsRow />

        <SectionRow title="Pending review" description="Employee submissions and client revision requests waiting for your decision." action={<span className="text-sm font-medium text-[#718074]">{pendingReviewProjects.length} awaiting review</span>}>
          {pendingReviewProjects.length === 0 ? <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-8 text-center"><p className="font-semibold text-[#203a2d]">Nothing waiting for review</p><p className="mt-1 text-sm text-[#718074]">Employee submissions and client revision requests will appear here.</p></div> : <div className="space-y-3">{pendingReviewProjects.map((project, index) => <Reveal key={project._id || project.id} index={index}><article className="rounded-xl border border-[#ead7b7] bg-[#fffaf1] p-4 transition hover:bg-[#fff5e5]"><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><h3 className="font-semibold text-[#203a2d]">{project.name}</h3><p className="mt-1 text-sm text-[#718074]">Client: {project.client?.name || "Client"} · Submitted {formatDate(project.deliverySubmittedAt)}</p><p className="mt-1 text-sm text-[#526458]">Employees: {project.employees?.length ? project.employees.map((employee) => employee.name).join(", ") : "No employees assigned"}</p><span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${project.deliveryStatus === DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-900"}`}>{project.deliveryStatus}</span></div><div className="flex w-full flex-col gap-3 sm:w-auto sm:min-w-56"><ProgressBar value={project.progressPercent} label="Overall SDLC progress" /><button type="button" onClick={() => setReviewProjectId(String(project._id ?? project.id ?? ""))} className="rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c]">Open review</button></div></div></article></Reveal>)}</div>}
        </SectionRow>

        <SectionRow title="Projects" description="Health, progress, team, delivery, and task planning." action={<span className="text-sm font-medium text-[#718074]">{projects.length} total</span>}>
          {projects.length === 0 ? <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-10 text-center"><p className="font-semibold text-[#203a2d]">No projects yet</p><p className="mt-1 text-sm text-[#718074]">Assign a project to get your portfolio started.</p><button type="button" onClick={() => openAssignment()} className="mt-4 rounded-lg bg-[#214b3a] px-4 py-2 text-sm font-semibold text-white">Assign project</button></div> : <div className="space-y-5">{projects.map((project, index) => <Reveal key={project._id} index={index}><article id={`project-${project._id}`} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><div className="flex flex-wrap items-center gap-3"><h3 className="text-xl font-semibold text-[#203a2d]">{project.name}</h3><HealthBadge score={project.healthScore} status={project.computedStatus} /></div><p className="mt-2 max-w-3xl text-sm leading-6 text-[#68756b]">{project.description || "No project description provided."}</p><p className="mt-2 text-sm text-[#718074]">Client: {project.client?.name || "Not assigned"} · Due {formatDate(project.endDate)}</p></div><button type="button" onClick={() => openAssignment(project)} className="rounded-lg border border-[#cbd6c9] bg-white px-3 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2]">Edit team</button></div>
            <div className="mt-4 flex flex-wrap items-center gap-2"><span className="mr-1 text-xs font-semibold uppercase tracking-wide text-[#849087]">Team</span>{(project.employees || []).length ? project.employees.map((employee) => <span key={employee._id} title={employee.name} className="inline-flex items-center gap-2 rounded-full bg-[#f3f5ef] py-1 pl-1 pr-3 text-xs font-medium text-[#42574a]"><span className="grid size-7 place-items-center rounded-full bg-[#dce8d9] text-[10px] font-bold text-[#365541]">{initials(employee.name)}</span>{employee.name}</span>) : <span className="text-sm text-[#849087]">No employees assigned</span>}</div>
            <div className="mt-5"><ProgressBar value={project.progressPercent} label="Overall SDLC progress" large /></div>
            <div className="mt-5"><SdlcProgress phases={project.phases || []} /></div>
            <ProjectTaskManager project={project} employees={users.employees} />
          </article></Reveal>)}</div>}
        </SectionRow>
      </div>

      {selectedReviewProject && <DeliveryReviewPanel key={reviewProjectId} project={selectedReviewProject} onRefresh={refreshDashboard} opened onClose={closeReview} />}

      {assignmentOpen && <div className="modal-backdrop fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#17281e]/50 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAssignment(); }}>
        <div role="dialog" aria-modal="true" aria-labelledby="assignment-title" className="modal-panel my-auto max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-[#fbfcf9] shadow-2xl">
          <div className="border-b border-[#e2e7dd] px-5 py-5 sm:px-7"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Project setup · Step {assignmentStep} of 3</p><h2 id="assignment-title" className="mt-1 text-xl font-semibold text-[#203a2d]">{editingProjectId ? "Update project team" : "Assign a project"}</h2></div><button type="button" aria-label="Close assignment" onClick={closeAssignment} className="grid size-9 place-items-center rounded-lg border border-[#d7dfd4] text-[#526458] hover:bg-white">×</button></div><div className="mt-4 grid grid-cols-3 gap-2">{[1, 2, 3].map((step) => <span key={step} className={`h-1.5 rounded-full transition-colors ${step <= assignmentStep ? "bg-[#527b5a]" : "bg-[#e2e7dd]"}`} />)}</div><div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs font-medium text-[#718074]"><span className={assignmentStep === 1 ? "text-[#214b3a]" : ""}>1. Project</span><span className={assignmentStep === 2 ? "text-[#214b3a]" : ""}>2. Client and dates</span><span className={assignmentStep === 3 ? "text-[#214b3a]" : ""}>3. Employees and review</span></div></div>
          <form onSubmit={saveProject} className="space-y-5 px-5 py-5 sm:px-7 sm:py-6">
            {assignmentStep === 1 && <div className="space-y-4"><label className="block text-sm font-semibold text-[#42574a]">Project name<input autoFocus required maxLength={160} value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal" placeholder="Name this project" /></label><label className="block text-sm font-semibold text-[#42574a]">Short description<textarea maxLength={4000} rows={3} value={projectForm.description} onChange={(event) => setProjectForm({ ...projectForm, description: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal leading-6" placeholder="What is the team delivering?" /></label><label className="block text-sm font-semibold text-[#42574a]">Project health status<select value={projectForm.status} onChange={(event) => setProjectForm({ ...projectForm, status: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5"><option value="ON_TRACK">On track</option><option value="AT_RISK">At risk</option><option value="CRITICAL">Critical</option><option value="COMPLETED">Completed</option></select></label></div>}
            {assignmentStep === 2 && <div className="space-y-4"><label className="block text-sm font-semibold text-[#42574a]">Choose the client<select required value={projectForm.clientId} onChange={(event) => setProjectForm({ ...projectForm, clientId: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal"><option value="">Select a client</option>{users.clients.map((client) => <option key={client._id} value={client._id}>{client.name} · {client.email}</option>)}</select></label><div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold text-[#42574a]">Start date<input type="date" value={projectForm.startDate} onChange={(event) => setProjectForm({ ...projectForm, startDate: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal" /></label><label className="block text-sm font-semibold text-[#42574a]">Target finish date<input type="date" value={projectForm.endDate} onChange={(event) => setProjectForm({ ...projectForm, endDate: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal" /></label></div>{projectForm.startDate && projectForm.endDate && projectForm.endDate < projectForm.startDate && <p role="alert" className="text-sm text-rose-700">Target finish date must be on or after the start date.</p>}</div>}
            {assignmentStep === 3 && <div className="space-y-5"><div><label className="block text-sm font-semibold text-[#42574a]">Find employees<input type="search" value={employeeSearch} onChange={(event) => setEmployeeSearch(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal" placeholder="Search by name or email" /></label><div className="mt-3 grid gap-2 sm:grid-cols-2">{filteredEmployees.length ? filteredEmployees.map((employee) => { const selected = projectForm.employeeIds.includes(employee._id); return <button key={employee._id} type="button" aria-pressed={selected} onClick={() => toggleEmployee(employee._id)} className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition ${selected ? "border-[#6f9872] bg-[#edf4eb]" : "border-[#e2e7dd] bg-white hover:border-[#b8cbb7]"}`}><span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#dce8d9] text-xs font-bold text-[#365541]">{initials(employee.name)}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#354a3c]">{employee.name}</span><span className="mt-0.5 block text-xs text-[#718074]">{employeeWorkloads[employee._id] || 0} active projects</span></span><span className={`grid size-5 shrink-0 place-items-center rounded-full text-xs ${selected ? "bg-[#527b5a] text-white" : "border border-[#cbd6c9] text-transparent"}`}>✓</span></button>; }) : <p className="col-span-full rounded-xl border border-dashed border-[#cbd6c9] p-5 text-center text-sm text-[#718074]">No employees match this search.</p>}</div>{projectForm.employeeIds.length > 0 && <div className="mt-3"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#718074]">Selected team · {projectForm.employeeIds.length}</p><div className="flex flex-wrap gap-2">{users.employees.filter((employee) => projectForm.employeeIds.includes(employee._id)).map((employee) => <span key={employee._id} className="inline-flex items-center gap-2 rounded-full bg-[#eaf2e8] py-1 pl-1 pr-1 text-xs font-semibold text-[#315d3b]"><span className="grid size-6 place-items-center rounded-full bg-white text-[9px]">{initials(employee.name)}</span>{employee.name}<button type="button" aria-label={`Remove ${employee.name}`} onClick={() => toggleEmployee(employee._id)} className="grid size-6 place-items-center rounded-full text-[#526458] hover:bg-white">×</button></span>)}</div></div>}</div>
              <div className="rounded-xl border border-[#dce5d9] bg-white p-4"><p className="text-xs font-bold uppercase tracking-wide text-[#66816d]">Assignment summary</p><p className="mt-2 font-semibold text-[#203a2d]">{projectForm.name || "Untitled project"}</p><p className="mt-1 text-sm text-[#526458]">Client: {users.clients.find((client) => client._id === projectForm.clientId)?.name || "Not selected"}</p><p className="mt-1 text-sm text-[#526458]">Team: {users.employees.filter((employee) => projectForm.employeeIds.includes(employee._id)).map((employee) => employee.name).join(", ") || "No employees selected"}</p><p className="mt-1 text-sm text-[#526458]">{formatDate(projectForm.startDate)} → {formatDate(projectForm.endDate)}</p></div>
            </div>}
            {assignmentError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{assignmentError}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e7dd] pt-4"><button type="button" onClick={() => assignmentStep === 1 ? closeAssignment() : setAssignmentStep((step) => step - 1)} className="rounded-lg px-4 py-2.5 text-sm font-semibold text-[#526458] hover:bg-[#f0f3ed]">{assignmentStep === 1 ? "Cancel" : "Back"}</button>{assignmentStep < 3 ? <button type="submit" disabled={assignmentStep === 2 && Boolean(projectForm.startDate && projectForm.endDate && projectForm.endDate < projectForm.startDate)} className="rounded-lg bg-[#214b3a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">Continue</button> : <button type="submit" disabled={savingProject || !projectForm.clientId} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">{savingProject && <Spinner label="Saving project" />}{savingProject ? "Saving…" : editingProjectId ? "Save project team" : "Assign project"}</button>}</div>
          </form>
        </div>
      </div>}
    </main>
  );
}
