"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "../../components/UiEffects";
import { HealthBadge, ProgressBar, SectionRow, StatChip, Reveal } from "../../components/DashboardPrimitives";

const emptyProjects = [];
const statusLabels = { ON_TRACK: "On track", AT_RISK: "At risk", CRITICAL: "Critical", COMPLETED: "Completed" };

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
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-xl font-semibold text-[#203a2d]">{project.name}</h3><p className="mt-1 text-sm leading-6 text-[#68756b]">{project.description || "No description provided."}</p></div><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${project.status === "COMPLETED" ? "bg-[#eaf2e8] text-[#315d3b]" : project.status === "CRITICAL" ? "bg-[#f8e9e7] text-[#8b3e39]" : project.status === "AT_RISK" ? "bg-[#fbf0df] text-[#805a22]" : "bg-[#eaf2e8] text-[#315d3b]"}`}>{statusLabels[project.status] || "On track"}</span><HealthBadge score={project.healthScore} /></div></div>
      {project.deliveryStatus === "Changes Requested" && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">Changes requested: {project.deliveryFeedback || "Review the project notes and update the work."}</p>}
      {project.progressIsStale && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">SDLC progress has not been updated recently.</p>}
      <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><ProgressBar value={project.progressPercent} label="Overall project progress" large /><p className="text-sm text-[#526458] sm:pb-1">Deadline: {formatDate(project.endDate)}</p></div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0e9] pt-4"><span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${project.checkInDone ? "bg-[#eaf2e8] text-[#315d3b]" : "bg-[#fbf0df] text-[#805a22]"}`}>{project.checkInDone ? "Check-in done" : "Check-in pending"}</span><Link href={projectUrl} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#214b3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18392c]">Open project</Link></div>
    </article>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-label="Loading employee dashboard" className="space-y-6">
      <Skeleton className="h-24 rounded-2xl ring-1 ring-slate-200" />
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

  const loadProjectDetails = useCallback(async () => {
    if (!projects.length) {
      setProjectDetails({});
      return;
    }
    try {
      const results = await Promise.all(projects.map(async (project) => {
        const detailResponse = await fetch(`/api/employee/projects/${project._id}`, { cache: "no-store" });
        const detail = await detailResponse.json();
        if (!detailResponse.ok) throw new Error(detail.message || "Unable to load project steps.");
        const phases = detail.project?.phases || [];
        const latestUpdate = phases.reduce((latest, phase) => Math.max(latest, new Date(phase.updatedAt || 0).getTime()), 0);
        return { project, phases, canSubmitDelivery: detail.project?.canSubmitDelivery || false, progressIsStale: latestUpdate > 0 && latestUpdate < Date.now() - 14 * 24 * 60 * 60 * 1000 && project.progressPercent < 100 && project.status !== "COMPLETED" };
      }));
      const projectsById = Object.fromEntries(results.map((result) => [result.project._id, { phases: result.phases, canSubmitDelivery: result.canSubmitDelivery, progressIsStale: result.progressIsStale }]));
      setProjectDetails(projectsById);
    } catch (loadError) {
      setError(loadError.message || "Unable to load project details.");
    }
  }, [projects]);

  useEffect(() => {
    if (!dashboard) return undefined;
    const timer = setTimeout(() => loadProjectDetails(), 0);
    return () => clearTimeout(timer);
  }, [dashboard, loadProjectDetails]);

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
            <SectionRow className="py-5" title="Today at a glance"><div className="flex flex-wrap gap-3" data-reveal-stagger><StatChip label="Assigned projects" value={stats.totalProjects ?? 0} /><StatChip label="Pending weekly check-ins" value={stats.pendingCheckins ?? 0} tone="amber" /><StatChip label="Open risks" value={stats.openRisks ?? 0} tone="rose" /></div></SectionRow>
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
