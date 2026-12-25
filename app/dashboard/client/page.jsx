"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import ClientShell from "./ClientShell";
import ProjectRequests from "./ProjectRequests";
import { Skeleton } from "../../components/UiEffects";
import { HealthBadge, ProgressBar, SectionRow, StepperPlain, Reveal } from "../../components/DashboardPrimitives";

const statusStyles = {
  ON_TRACK: "bg-emerald-100 text-emerald-800",
  AT_RISK: "bg-amber-100 text-amber-800",
  CRITICAL: "bg-rose-100 text-rose-800",
  COMPLETED: "bg-sky-100 text-sky-800",
};
const statusLabels = {
  ON_TRACK: "On Track",
  AT_RISK: "At Risk",
  CRITICAL: "Critical",
  COMPLETED: "Completed",
};

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not set"
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function DashboardSkeleton() {
  return (
    <div aria-label="Loading client dashboard" className="space-y-5">
      <Skeleton className="h-40 rounded-2xl ring-1 ring-[#e2e7dd]" />
      <Skeleton className="h-52 rounded-2xl ring-1 ring-[#e2e7dd]" />
      {[1, 2].map((item) => <Skeleton key={item} className="h-72 rounded-2xl ring-1 ring-[#e2e7dd]" />)}
    </div>
  );
}

function ProjectCard({ project }) {
  const status = statusLabels[project.status] ? project.status : "AT_RISK";
  const reviewDue = project.deliveryStatus === "Approved and Handed Over" && project.finalReview?.cycle !== project.deliveryCycle;
  return (
    <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] transition duration-200 hover:-translate-y-0.5 hover:shadow-md sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0"><h3 className="text-xl font-semibold text-[#203a2d] sm:text-2xl">{project.name}</h3><p className="mt-2 max-w-3xl text-sm leading-6 text-[#68756b]">{project.description || "Your team is getting this project ready."}</p></div>
        <HealthBadge score={project.healthScore} />
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><ProgressBar value={project.progressPercent} label="Project progress" large /><p className="text-sm font-medium text-[#526458] sm:pb-1">Expected finish: {formatDate(project.endDate)}</p></div>
      <StepperPlain phases={project.phases || []} progressPercent={project.progressPercent || 0} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0e9] pt-4">
        <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${project.deliveryStatus === "Client Accepted" ? "bg-[#eaf2e8] text-[#315d3b]" : "bg-[#f3f5ef] text-[#526458]"}`}>{project.deliveryStatus === "Approved and Handed Over" ? "Delivered for your review" : project.deliveryStatus === "Client Accepted" ? "Accepted" : project.deliveryStatus === "Revision Requested by Client" ? "Revision requested" : "In progress"}</span>
        <div className="flex flex-wrap gap-2"><Link href={`/dashboard/client/projects/${project._id}`} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#cbd6c9] px-4 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2]">{project.feedbackSubmittedThisWeek ? "View project" : "Share weekly feedback"}</Link>{reviewDue && <Link href={`/dashboard/client/projects/${project._id}`} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#214b3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18392c]">Review your delivered project</Link>}</div>
      </div>
    </article>
  );
}

export default function ClientDashboardPage() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch("/api/client/dashboard", { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load your dashboard.");
      setDashboard(result);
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

  const projects = dashboard?.projects || [];
  return (
    <ClientShell name={dashboard?.user?.name}>
      <main className="mx-auto max-w-6xl px-5 py-6 font-sans sm:px-8 sm:py-9">
        <header className="mb-2 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Your client workspace</p>
            <h1 className="mt-1 text-3xl font-semibold text-[#203a2d]">Hello{dashboard?.user?.name ? `, ${dashboard.user.name}` : ""}</h1>
          </div>
          <button type="button" onClick={() => loadDashboard()} disabled={refreshing} className="rounded-lg border border-[#cbd6c9] bg-white px-4 py-2.5 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2] disabled:cursor-wait disabled:opacity-60">
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </header>

        {error && (
          <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{error}</span>
            <button type="button" onClick={() => loadDashboard(true)} className="font-semibold underline">Retry</button>
          </div>
        )}

        {loading ? <DashboardSkeleton /> : dashboard ? (
          <>
            <ProjectRequests />
            <SectionRow eyebrow="Your work" title="My Projects" description="Follow progress, see what is next, and share feedback when you are ready." action={<span className="text-sm font-medium text-[#718074]">{projects.length} {projects.length === 1 ? "project" : "projects"}</span>}>
              {projects.length === 0 ? <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-10 text-center"><p className="text-lg font-semibold text-[#203a2d]">Your projects will appear here</p><p className="mt-2 text-sm text-[#718074]">Start by sending the team a project request above.</p></div> : <div className="space-y-5">{projects.map((project, index) => <Reveal key={project._id} index={index}><ProjectCard project={project} /></Reveal>)}</div>}
            </SectionRow>
          </>
        ) : null}
      </main>
    </ClientShell>
  );
}
