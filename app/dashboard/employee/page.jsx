"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "../../components/UiEffects";
import { HealthBadge, ProgressBar, SectionRow, StatChip, StepperPlain, Reveal } from "../../components/DashboardPrimitives";

const emptyProjects = [];

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not set" : date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function ProjectCard({ project }) {
  const projectUrl = `/dashboard/employee/projects/${project._id}`;
  return (
    <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] transition duration-200 hover:-translate-y-0.5 hover:shadow-md sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-xl font-semibold text-[#203a2d]">{project.name}</h3><p className="mt-1 text-sm leading-6 text-[#68756b]">{project.description || "No description provided."}</p></div><HealthBadge score={project.healthScore} /></div>
      {project.deliveryStatus === "Changes Requested" && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">Changes requested: {project.deliveryFeedback || "Review the project notes and update the work."}</p>}
      <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><ProgressBar value={project.progressPercent} label="Project progress" large /><p className="text-sm text-[#526458] sm:pb-1">Due {formatDate(project.endDate)}</p></div>
      <StepperPlain phases={project.phases || []} progressPercent={project.progressPercent || 0} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0e9] pt-4"><span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${project.checkInDone ? "bg-[#eaf2e8] text-[#315d3b]" : "bg-[#fbf0df] text-[#805a22]"}`}>{project.checkInDone ? "Weekly update sent" : "Weekly update needed"}</span><div className="flex flex-wrap gap-2"><Link href={`${projectUrl}#weekly-checkin`} className="rounded-lg border border-[#cbd6c9] px-3 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2]">Update progress</Link><Link href={`${projectUrl}#project-risks`} className="rounded-lg border border-[#cbd6c9] px-3 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2]">Manage risks</Link>{project.canSubmitDelivery && <Link href={`${projectUrl}#delivery`} className="rounded-lg bg-[#214b3a] px-3 py-2 text-sm font-semibold text-white hover:bg-[#18392c]">Submit to Admin</Link>}</div></div>
    </article>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-label="Loading employee dashboard" className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((item) => <Skeleton key={item} className="h-28 rounded-2xl ring-1 ring-slate-200" />)}
      </div>
      {[1, 2].map((item) => <Skeleton key={item} className="h-56 rounded-2xl ring-1 ring-slate-200" />)}
    </div>
  );
}

export default function EmployeeDashboardPage() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [tasks, setTasks] = useState([]);
  const [tasksDueCount, setTasksDueCount] = useState(0);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState("");
  const [projectDetails, setProjectDetails] = useState({});

  const loadDashboard = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch("/api/employee/dashboard", { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load your dashboard.");
      setDashboard(data);
    } catch (loadError) {
      setError(loadError.message || "Unable to load your dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    const timer = setTimeout(() => loadDashboard(true), 0);
    return () => clearTimeout(timer);
  }, [loadDashboard]);

  const projects = dashboard?.projects || emptyProjects;

  const loadProjectWork = useCallback(async () => {
    if (!projects.length) {
      setTasks([]);
      setTasksDueCount(0);
      return;
    }
    setTasksLoading(true);
    setTasksError("");
    try {
      const results = await Promise.all(projects.map(async (project) => {
        const [detailResponse, taskResponse] = await Promise.all([
          fetch(`/api/employee/projects/${project._id}`, { cache: "no-store" }),
          fetch(`/api/employee/projects/${project._id}/tasks`, { cache: "no-store" }),
        ]);
        const [detail, taskData] = await Promise.all([detailResponse.json(), taskResponse.json()]);
        if (!detailResponse.ok) throw new Error(detail.message || "Unable to load project steps.");
        if (!taskResponse.ok) throw new Error(taskData.message || "Unable to load assigned tasks.");
        return { project, phases: detail.project?.phases || [], canSubmitDelivery: detail.project?.canSubmitDelivery || false, tasks: (taskData.tasks || []).map((task) => ({ ...task, projectId: project._id, projectName: project.name })) };
      }));
      const projectsById = Object.fromEntries(results.map((result) => [result.project._id, { phases: result.phases, canSubmitDelivery: result.canSubmitDelivery }]));
      setProjectDetails(projectsById);
      const allTasks = results.flatMap((result) => result.tasks).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
      const currentTime = Date.now();
      setTasks(allTasks);
      setTasksDueCount(allTasks.filter((task) => task.status !== "Done" && new Date(task.dueDate).getTime() <= currentTime + 7 * 24 * 60 * 60 * 1000).length);
    } catch (loadError) {
      setTasksError(loadError.message || "Unable to load assigned tasks.");
    } finally {
      setTasksLoading(false);
    }
  }, [projects]);

  useEffect(() => {
    if (!dashboard) return undefined;
    const timer = setTimeout(() => loadProjectWork(), 0);
    return () => clearTimeout(timer);
  }, [dashboard, loadProjectWork]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const stats = dashboard?.stats || {};

  return (
    <main className="min-h-screen bg-[#f7f7f2] px-4 py-5 font-sans text-[#20342b] sm:px-6 sm:py-8 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Project Pulse · Employee</p>
            <h1 className="mt-1 text-3xl font-semibold text-[#203a2d]">Your work, in focus</h1>
            {dashboard?.user && <p className="mt-1 text-sm text-[#718074]">Welcome back, {dashboard.user.name}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => loadDashboard()} disabled={refreshing} className="rounded-lg border border-[#cbd6c9] bg-white px-4 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2] disabled:opacity-60">
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
            <button type="button" onClick={handleLogout} className="rounded-lg bg-[#214b3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18392c]">
              Log out
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{error}</span>
            <button type="button" onClick={() => loadDashboard(true)} className="font-semibold underline">Retry</button>
          </div>
        )}

        {loading ? <DashboardSkeleton /> : dashboard ? (
          <>
            <SectionRow className="py-5" title="Today at a glance"><div className="flex flex-wrap gap-3" data-reveal-stagger><StatChip label="Assigned projects" value={stats.totalProjects ?? 0} /><StatChip label="Pending check-ins" value={stats.pendingCheckins ?? 0} tone="amber" /><StatChip label="Open risks" value={stats.openRisks ?? 0} tone="rose" /><StatChip label="Tasks due soon" value={tasksDueCount} tone="neutral" note="Within 7 days" /></div></SectionRow>
            <SectionRow title="My Tasks" description="Your assigned work, ordered by due date." action={tasksError && <button type="button" onClick={loadProjectWork} className="text-sm font-semibold text-rose-700 underline">Retry loading tasks</button>}>
              {tasksError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{tasksError}</p>}
              {tasksLoading ? <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div> : tasks.length ? <div className="space-y-3">{tasks.map((task, index) => <Reveal key={task._id} index={index}><article className="flex flex-wrap items-start justify-between gap-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-[#e2e7dd]"><div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-[#718074]">{task.projectName} · {task.sdlcPhase}</p><h3 className="mt-1 font-semibold text-[#203a2d]">{task.title}</h3><p className="mt-1 line-clamp-2 text-sm text-[#68756b]">{task.description}</p></div><div className="flex items-center gap-3"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${task.status === "Done" ? "bg-[#eaf2e8] text-[#315d3b]" : task.status === "In Progress" ? "bg-[#fbf0df] text-[#805a22]" : "bg-slate-100 text-slate-600"}`}>{task.status}</span><span className="text-xs text-[#718074]">Due {formatDate(task.dueDate)}</span><Link href={`/dashboard/employee/projects/${task.projectId}`} className="text-sm font-semibold text-[#365541] underline">Open</Link></div></article></Reveal>)}</div> : <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-8 text-center"><p className="font-semibold text-[#203a2d]">No assigned tasks yet</p><p className="mt-1 text-sm text-[#718074]">When work is assigned to you, it will appear here.</p></div>}
            </SectionRow>
            <SectionRow title="Assigned Projects" description="Update project steps, submit check-ins, and keep the team informed." action={<span className="text-sm text-[#718074]">{projects.length} projects</span>}>
              {projects.length ? <div className="space-y-5">{projects.map((project, index) => <Reveal key={project._id} index={index}><ProjectCard project={{ ...project, ...projectDetails[project._id] }} /></Reveal>)}</div> : <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-8 text-center"><p className="font-semibold text-[#203a2d]">No projects assigned yet</p><p className="mt-1 text-sm text-[#718074]">Assigned projects will appear here.</p></div>}
            </SectionRow>
          </>
        ) : null}

        <footer className="mt-10 border-t border-slate-200 py-5 text-center text-xs text-slate-500">
          Project Pulse · Your team’s project health, in one place.
        </footer>
      </div>
    </main>
  );
}

function SummaryCard({ label, value, description, accent }) {
  return (
    <div data-reveal className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className={`mt-3 text-3xl font-bold ${accent}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{description}</p>
    </div>
  );
}
