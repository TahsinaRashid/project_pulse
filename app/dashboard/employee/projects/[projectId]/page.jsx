"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../../../components/UiEffects";
import { activityDescriptionForDisplay, HealthBadge, SectionRow } from "../../../../components/DashboardPrimitives";
import EmployeeSdlcStepper from "../../../../components/EmployeeSdlcStepper";
import EmployeeTasks from "./EmployeeTasks";
import { DELIVERY_STATUS, normalizeDeliveryStatus } from "../../../../../lib/deliveryStatus";

const severityStyles = {
  LOW: "bg-[#eaf2e8] text-[#315d3b]",
  MEDIUM: "bg-[#fbf0df] text-[#805a22]",
  HIGH: "bg-[#f8e9e7] text-[#8b3e39]",
};
const sectionKeys = ["sdlc", "checkin", "risks", "delivery", "readiness", "health", "history"];

function getSectionUrl(key, projectId) {
  const paths = {
    sdlc: `/api/employee/projects/${projectId}/sdlc`,
    checkin: `/api/employee/checkins?projectId=${projectId}`,
    risks: `/api/employee/projects/${projectId}/risks`,
    delivery: `/api/employee/projects/${projectId}/delivery`,
    readiness: `/api/employee/projects/${projectId}/readiness`,
    health: `/api/employee/projects/${projectId}/health`,
    history: `/api/employee/projects/${projectId}/history`,
  };
  return paths[key];
}

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not set" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function ProjectSkeleton() {
  return <div aria-label="Loading project" className="space-y-5"><Skeleton className="h-48 rounded-2xl" /></div>;
}

function SectionLoading() {
  return <Skeleton aria-label="Loading section" className="h-20 rounded-xl" />;
}

function SectionError({ message, onRetry }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{message}</span><button type="button" onClick={onRetry} className="font-semibold underline">Retry</button></div>;
}

export default function EmployeeProjectPage() {
  const { projectId } = useParams();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [sections, setSections] = useState({
    sdlc: { value: null, loading: true, error: "" },
    checkin: { value: null, loading: true, error: "" },
    risks: { value: null, loading: true, error: "" },
    delivery: { value: null, loading: true, error: "" },
    readiness: { value: null, loading: true, error: "" },
    health: { value: null, loading: true, error: "" },
    history: { value: null, loading: true, error: "" },
  });
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [checkin, setCheckin] = useState({ progressSummary: "", blockers: "", confidenceLevel: "3" });
  const [phaseEdits, setPhaseEdits] = useState([]);
  const [riskForm, setRiskForm] = useState({ title: "", severity: "MEDIUM", mitigationPlan: "" });
  const [mitigationPlans, setMitigationPlans] = useState({});
  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [savingRisk, setSavingRisk] = useState(false);
  const [savingRiskId, setSavingRiskId] = useState("");
  const [deliveryForm, setDeliveryForm] = useState({
    githubUrl: "",
    liveUrl: "",
    loginUrlOrNote: "",
    adminUsername: "",
    adminPassword: "",
    deliveryNote: "",
  });
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [deliveryError, setDeliveryError] = useState("");
  const [deliveryFieldErrors, setDeliveryFieldErrors] = useState({});

  function updateDeliveryField(field, value) {
    setDeliveryForm((current) => ({ ...current, [field]: value }));
    setDeliveryError("");
    setDeliveryFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  const loadSection = useCallback(async (key) => {
    setSections((current) => ({ ...current, [key]: { ...current[key], loading: true, error: "" } }));
    try {
      const response = await fetch(getSectionUrl(key, projectId), { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok && !(key === "readiness" && response.status === 400)) {
        throw new Error(result.message || "Unable to load this section.");
      }
      const values = {
        sdlc: result,
        checkin: result.checkin,
        risks: result.risks || [],
        delivery: result.deliveryPackage,
        readiness: result,
        health: result.health,
        history: result.timeline || [],
      };
      setSections((current) => ({ ...current, [key]: { value: values[key], loading: false, error: "" } }));
      if (key === "sdlc") setPhaseEdits((result.phases || []).map((phase) => ({ ...phase })));
      if (key === "risks") {
        setMitigationPlans(Object.fromEntries((result.risks || []).map((risk) => [risk._id, risk.mitigationPlan || ""])));
      }
      if (key === "delivery" && result.deliveryPackage) {
        setDeliveryForm({
          githubUrl: result.deliveryPackage.githubUrl || "",
          liveUrl: result.deliveryPackage.liveUrl || "",
          loginUrlOrNote: result.deliveryPackage.loginUrlOrNote || "",
          adminUsername: result.deliveryPackage.adminUsername || "",
          adminPassword: "",
          deliveryNote: result.deliveryPackage.deliveryNote || "",
        });
      }
    } catch (loadError) {
      setSections((current) => ({ ...current, [key]: { ...current[key], loading: false, error: loadError.message || "Unable to load this section." } }));
    } finally {
      setSections((current) => current[key]?.loading ? { ...current, [key]: { ...current[key], loading: false } } : current);
    }
  }, [projectId, router]);

  const loadProject = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch(`/api/employee/projects/${projectId}`, { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project details.");
      setData(result);
    } catch (loadError) {
      setError(loadError.message || "Unable to load project details.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [projectId, router]);

  const loadEverything = useCallback(async (initial = false) => {
    await Promise.all([
      loadProject(initial),
      ...sectionKeys.map((key) => loadSection(key)),
    ]);
  }, [loadProject, loadSection]);

  useEffect(() => {
    const timer = setTimeout(() => loadEverything(true), 0);
    return () => clearTimeout(timer);
  }, [loadEverything]);

  function updatePhase(name, field, value) {
    setPhaseEdits((current) => current.map((phase) => phase.name === name ? {
      ...phase,
      [field]: value,
      ...(field === "progressPercent" ? { status: value >= 100 ? "Completed" : value > 0 ? "In Progress" : "Not Started" } : {}),
    } : phase));
  }

  async function submitCheckin(event) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    setSavingCheckin(true);
    try {
      const response = await fetch("/api/employee/checkins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          progressSummary: checkin.progressSummary,
          blockers: checkin.blockers,
          confidenceLevel: Number(checkin.confidenceLevel),
          ...(phaseEdits.length === 7 ? { phases: phaseEdits.map(({ name, progressPercent, notes }) => ({ name, progressPercent: Number(progressPercent), notes: notes || "" })) } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to submit your check-in.");
      setNotice("Weekly check-in submitted.");
      setCheckin({ progressSummary: "", blockers: "", confidenceLevel: "3" });
      await Promise.all([loadProject(), loadSection("checkin"), loadSection("sdlc"), loadSection("health"), loadSection("history"), loadSection("readiness")]);
    } catch (submitError) {
      setActionError(submitError.message || "Unable to submit your check-in.");
    } finally {
      setSavingCheckin(false);
    }
  }

  async function submitRisk(event) {
    event.preventDefault();
    setActionError("");
    setNotice("");
    setSavingRisk(true);
    try {
      const response = await fetch(`/api/employee/projects/${projectId}/risks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(riskForm),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to create the risk.");
      setNotice("Risk added to the project.");
      setRiskForm({ title: "", severity: "MEDIUM", mitigationPlan: "" });
      setRiskModalOpen(false);
      await Promise.all([loadSection("risks"), loadSection("health"), loadSection("history")]);
    } catch (submitError) {
      setActionError(submitError.message || "Unable to create the risk.");
    } finally {
      setSavingRisk(false);
    }
  }

  async function updateRisk(risk, changes) {
    setActionError("");
    setNotice("");
    setSavingRiskId(risk._id);
    try {
      const response = await fetch(`/api/employee/projects/${projectId}/risks/${risk._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update the risk.");
      setNotice(changes.status ? `Risk marked ${changes.status === "OPEN" ? "open" : "resolved"}.` : "Mitigation plan updated.");
      await Promise.all([loadSection("risks"), loadSection("health"), loadSection("history")]);
    } catch (updateError) {
      setActionError(updateError.message || "Unable to update the risk.");
    } finally {
      setSavingRiskId("");
    }
  }

  async function submitDelivery(event) {
    event?.preventDefault();
    setActionError("");
    setDeliveryError("");
    setNotice("");
    setSavingDelivery(true);
    try {
      const response = await fetch(`/api/employee/projects/${projectId}/delivery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(deliveryForm),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 400 && result.fieldErrors) {
          setDeliveryFieldErrors(result.fieldErrors);
          setDeliveryError(result.message || "Please correct the highlighted fields.");
          return;
        }
        throw new Error(result.message || "Unable to submit delivery.");
      }
      setDeliveryFieldErrors({});
      setNotice(result.message || "Project submitted to Admin.");
      setDeliveryForm((current) => ({ ...current, adminPassword: "" }));
      await Promise.all([loadProject(), loadSection("delivery"), loadSection("readiness"), loadSection("history")]);
    } catch (submitError) {
      setDeliveryError(submitError.message || "Unable to submit delivery.");
    } finally {
      setSavingDelivery(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const project = data?.project;
  const checkinData = sections.checkin.value;
  const risks = sections.risks.value || [];
  const deliveryPackage = sections.delivery.value;
  const timeline = sections.history.value || [];
  const sdlc = sections.sdlc.value;
  const readiness = sections.readiness.value;
  const health = sections.health.value;
  const progressPercent = sdlc?.progressPercent ?? 0;
  const checkinExists = Boolean(checkinData);
  const deliveryStatus = normalizeDeliveryStatus(project?.deliveryStatus);
  const deliveryState = readiness?.state;
  const canSubmitDelivery = Boolean(readiness?.ready)
    && ["can_submit", "changes_requested"].includes(deliveryState);
  const isChangesRequested = deliveryState
    ? deliveryState === "changes_requested"
    : deliveryStatus === DELIVERY_STATUS.CHANGES_REQUESTED;
  const isSubmittedForReview = deliveryState
    ? deliveryState === "already_submitted"
    : [DELIVERY_STATUS.SUBMITTED_TO_ADMIN, DELIVERY_STATUS.REVISION_REQUESTED_BY_CLIENT].includes(deliveryStatus);
  const isHandedOver = deliveryState
    ? deliveryState === "handed_over"
    : deliveryStatus === DELIVERY_STATUS.HANDED_OVER;
  const isAccepted = deliveryState
    ? deliveryState === "accepted"
    : deliveryStatus === DELIVERY_STATUS.CLIENT_ACCEPTED || project?.status === "COMPLETED";
  const canEditDelivery = deliveryState
    ? ["can_submit", "not_ready", "changes_requested"].includes(deliveryState)
    : [DELIVERY_STATUS.IN_PROGRESS, DELIVERY_STATUS.CHANGES_REQUESTED].includes(deliveryStatus);

  return (
    <main className="min-h-screen bg-[#f7f7f2] px-4 py-5 font-sans text-[#20342b] sm:px-6 sm:py-8 lg:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Link href="/dashboard/employee" className="text-sm font-semibold text-[#52735c] hover:text-[#214b3a]">← Employee dashboard</Link>
          <div className="flex gap-2"><button type="button" onClick={() => loadEverything()} disabled={refreshing} className="rounded-lg border border-[#cbd6c9] bg-white px-3 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2] disabled:opacity-60">{refreshing ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={handleLogout} className="rounded-lg bg-[#214b3a] px-3 py-2 text-sm font-semibold text-white hover:bg-[#18392c]">Log out</button></div>
        </header>
        {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadProject(true)} className="font-semibold underline">Retry</button></div>}
        <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
        {actionError && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</div>}

        {loading ? <ProjectSkeleton /> : project ? <div className="space-y-1">
          <SectionRow eyebrow="Project workspace" title={project.name} action={health ? <HealthBadge score={health.score} status={health.status} /> : sections.health.loading ? <Skeleton className="h-7 w-24 rounded-full" /> : <button type="button" onClick={() => loadSection("health")} className="text-xs font-semibold text-rose-700 underline">Health status unavailable. Retry</button>}>
            <div className="relative overflow-hidden rounded-2xl border border-[#dce5d9] bg-linear-to-r from-[#edf4eb] via-white to-[#fffaf2] p-5 shadow-sm sm:p-6">
              <p className="max-w-3xl text-sm leading-6 text-[#526458]">{project.description || "No project description provided."}</p>
              {isChangesRequested && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><span className="font-semibold">Changes requested by admin: </span>{project.deliveryFeedback || "Review the project and update the work."}</p>}
              {isHandedOver && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">Delivered to the client.</p>}
              {isAccepted && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">The client accepted the project.</p>}
              <p className="mt-5 text-sm font-medium text-[#526458]">Project timeline: {formatDate(project.startDate)} – {formatDate(project.endDate)}</p>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-[#718074]">Delivery: {isSubmittedForReview ? "Submitted, waiting for admin review" : isChangesRequested ? "Changes requested by admin" : isHandedOver ? "Delivered to the client" : isAccepted ? "Client accepted" : deliveryStatus}</p>
            </div>
          </SectionRow>

          <SectionRow title="SDLC progress" description={checkinExists ? "This week’s phase update has been submitted." : "Adjust phase progress and notes, then include them with this week’s check-in."}>
            {sections.sdlc.loading ? <SectionLoading /> : sections.sdlc.error ? <SectionError message={sections.sdlc.error} onRetry={() => loadSection("sdlc")} /> : <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] sm:p-6"><EmployeeSdlcStepper phases={checkinExists ? sdlc?.phases || [] : phaseEdits} progressPercent={progressPercent} editable={!checkinExists} onPhaseChange={updatePhase} /></div>}
          </SectionRow>

          <SectionRow title="Work brief" description="Tasks assigned to you for this project."><EmployeeTasks projectId={projectId} onTasksChanged={() => loadSection("readiness")} /></SectionRow>

          <SectionRow title="Weekly check-in" description="One update for this project each week.">
            {sections.checkin.loading ? <SectionLoading /> : sections.checkin.error ? <SectionError message={sections.checkin.error} onRetry={() => loadSection("checkin")} /> : checkinExists ? <article className="rounded-2xl border border-[#cfe0ce] bg-[#f1f6ef] p-5"><p className="font-semibold text-[#315d3b]">This week’s check-in is complete</p><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#354a3c]">{checkinData.progressSummary}</p>{checkinData.blockers && <p className="mt-2 text-sm text-[#526458]"><span className="font-semibold">Blockers: </span>{checkinData.blockers}</p>}</article> : (
              <form id="weekly-checkin" onSubmit={submitCheckin} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#e2e7dd] sm:p-6">
                <label className="block text-sm font-semibold text-[#42574a]">Progress summary <span className="text-rose-600">*</span><textarea required maxLength={2000} rows={3} value={checkin.progressSummary} onChange={(event) => setCheckin({ ...checkin, progressSummary: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 outline-none focus:border-[#66816d] focus:bg-white" placeholder="What moved forward this week?" /></label>
                <label className="block text-sm font-semibold text-[#42574a]">Blockers or challenges<textarea maxLength={2000} rows={2} value={checkin.blockers} onChange={(event) => setCheckin({ ...checkin, blockers: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 outline-none focus:border-[#66816d] focus:bg-white" placeholder="Anything slowing the work down? (optional)" /></label>
                <label className="block max-w-xs text-sm font-semibold text-[#42574a]">Confidence level<select required value={checkin.confidenceLevel} onChange={(event) => setCheckin({ ...checkin, confidenceLevel: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5">{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} / 5</option>)}</select></label>
                <button type="submit" disabled={savingCheckin} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">{savingCheckin && <Spinner label="Submitting check-in" />}{savingCheckin ? "Submitting…" : "Submit weekly check-in"}</button>
              </form>
            )}
          </SectionRow>

          <SectionRow title="Risks" description="Keep project blockers visible and up to date." action={<button type="button" onClick={() => setRiskModalOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c]"><span aria-hidden="true">＋</span>Add risk</button>}>
            {sections.risks.loading ? <SectionLoading /> : sections.risks.error ? <SectionError message={sections.risks.error} onRetry={() => loadSection("risks")} /> : risks.length === 0 ? <div className="rounded-xl border border-dashed border-[#cbd6c9] bg-white px-4 py-8 text-center text-sm text-[#718074]">No risks reported for this project.</div> : <div className="space-y-3">{risks.map((risk) => <article key={risk._id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-[#e2e7dd]"><div className="flex flex-wrap items-start justify-between gap-3"><h3 className="font-semibold text-[#203a2d]">{risk.title}</h3><div className="flex gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${severityStyles[risk.severity] || severityStyles.LOW}`}>{risk.severity}</span><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${risk.status === "OPEN" ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-700"}`}>{risk.status === "OPEN" ? "Open" : "Resolved"}</span></div></div><details className="mt-3 border-t border-[#edf0e9] pt-3"><summary className="cursor-pointer text-sm font-semibold text-[#52735c]">Risk details and actions</summary><p className="mt-3 text-sm text-[#526458]">{risk.mitigationPlan || "No mitigation plan provided."}</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><input aria-label={`Mitigation plan for ${risk.title}`} value={mitigationPlans[risk._id] ?? ""} onChange={(event) => setMitigationPlans({ ...mitigationPlans, [risk._id]: event.target.value })} className="min-w-0 flex-1 rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d]" placeholder="Update mitigation plan" /><button type="button" disabled={savingRiskId === risk._id || (mitigationPlans[risk._id] ?? "") === (risk.mitigationPlan || "")} onClick={() => updateRisk(risk, { mitigationPlan: mitigationPlans[risk._id] ?? "" })} className="rounded-lg border border-[#cbd6c9] px-3 py-2 text-sm font-semibold text-[#365541] disabled:opacity-50">{savingRiskId === risk._id ? "Saving…" : "Save plan"}</button><button type="button" disabled={savingRiskId === risk._id} onClick={() => updateRisk(risk, { status: risk.status === "OPEN" ? "RESOLVED" : "OPEN" })} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{risk.status === "OPEN" ? "Resolve" : "Reopen"}</button></div></details></article>)}</div>}
          </SectionRow>

          {isSubmittedForReview && <SectionRow title="Submitted, waiting for admin review" description="Your package is read-only while the Admin reviews it.">
            {sections.delivery.loading ? <SectionLoading /> : sections.delivery.error ? <SectionError message={sections.delivery.error} onRetry={() => loadSection("delivery")} /> : deliveryPackage ? <>
            <article className="space-y-3 rounded-2xl border border-[#cfe0ce] bg-[#f1f6ef] p-5 sm:p-6">
              <div className="flex flex-wrap gap-3"><a href={deliveryPackage.githubUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-[#315d3b] underline">Open GitHub repository</a><a href={deliveryPackage.liveUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-[#315d3b] underline">Open live website</a></div>
              <p className="text-sm text-[#354a3c]"><span className="font-semibold">Login details: </span>{deliveryPackage.loginUrlOrNote || "No login link or note provided."}</p>
              {deliveryPackage.adminUsername && <p className="break-all text-sm text-[#354a3c]"><span className="font-semibold">Admin email or username: </span>{deliveryPackage.adminUsername}</p>}
              {deliveryPackage.credentialsStatus && deliveryPackage.credentialsStatus !== "ok" && <p className="text-sm text-amber-800">Credentials could not be read from this submission. Re-enter them when resubmitting.</p>}
              <p className="text-sm font-semibold text-[#315d3b]">Credentials submitted</p>
              <p className="whitespace-pre-wrap text-sm leading-6 text-[#354a3c]"><span className="font-semibold">Delivery note: </span>{deliveryPackage.deliveryNote}</p>
            </article>
            </> : <p className="text-sm text-[#718074]">No delivery package is available.</p>}
          </SectionRow>}

          {canEditDelivery && <SectionRow title="Submit to Admin" description="Send the finished work for review. You will not hand it over directly to the client.">
            {sections.delivery.loading ? <SectionLoading /> : sections.delivery.error ? <SectionError message={sections.delivery.error} onRetry={() => loadSection("delivery")} /> : <form id="delivery" noValidate onSubmit={submitDelivery} className="space-y-4 rounded-2xl border border-[#dce5d9] bg-white p-5 shadow-sm sm:p-6">
              {isChangesRequested && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p><span className="font-semibold">Changes requested by admin: </span>{project.deliveryFeedback || "Please review the work and submit it again."}</p>{deliveryPackage && <p className="mt-2">Your previous submission is saved. You can update these details and submit again; earlier submissions are kept.</p>}{deliveryPackage?.credentialsStatus && deliveryPackage.credentialsStatus !== "ok" && <p className="mt-2">The saved sign-in details could not be read, so enter them again below.</p>}</div>}
              <p className="text-sm text-[#526458]">{readiness?.ready ? "This project is ready for Admin review." : `To submit, complete the project readiness steps below. Current SDLC progress: ${progressPercent}%.`}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-[#42574a]">GitHub repository link<input required type="url" maxLength={2048} aria-invalid={Boolean(deliveryFieldErrors.githubUrl)} value={deliveryForm.githubUrl} onChange={(event) => updateDeliveryField("githubUrl", event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" placeholder="https://github.com/owner/repository" />{deliveryFieldErrors.githubUrl?.map((message) => <span key={message} className="mt-1 block text-xs font-medium text-rose-700">{message}</span>)}</label>
                <label className="block text-sm font-semibold text-[#42574a]">Live website link<input required type="url" maxLength={2048} aria-invalid={Boolean(deliveryFieldErrors.liveUrl)} value={deliveryForm.liveUrl} onChange={(event) => updateDeliveryField("liveUrl", event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" placeholder="https://your-site.example" />{deliveryFieldErrors.liveUrl?.map((message) => <span key={message} className="mt-1 block text-xs font-medium text-rose-700">{message}</span>)}</label>
              </div>
              <label className="block text-sm font-semibold text-[#42574a]">Login link or note <span className="font-normal text-[#718074]">(optional)</span><input maxLength={1000} aria-invalid={Boolean(deliveryFieldErrors.loginUrlOrNote)} value={deliveryForm.loginUrlOrNote} onChange={(event) => updateDeliveryField("loginUrlOrNote", event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" placeholder="Where the client should sign in, or a short note" />{deliveryFieldErrors.loginUrlOrNote?.map((message) => <span key={message} className="mt-1 block text-xs font-medium text-rose-700">{message}</span>)}</label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-[#42574a]">Admin email or username<input required maxLength={320} autoComplete="off" aria-invalid={Boolean(deliveryFieldErrors.adminUsername)} value={deliveryForm.adminUsername} onChange={(event) => updateDeliveryField("adminUsername", event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" />{deliveryFieldErrors.adminUsername?.map((message) => <span key={message} className="mt-1 block text-xs font-medium text-rose-700">{message}</span>)}</label>
                <label className="block text-sm font-semibold text-[#42574a]">Admin password<input required type="password" maxLength={1024} autoComplete="new-password" aria-invalid={Boolean(deliveryFieldErrors.adminPassword)} value={deliveryForm.adminPassword} onChange={(event) => updateDeliveryField("adminPassword", event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal" />{deliveryFieldErrors.adminPassword?.map((message) => <span key={message} className="mt-1 block text-xs font-medium text-rose-700">{message}</span>)}</label>
              </div>
              <p className="text-xs leading-5 text-[#718074]">Share a temporary password and ask the client to change it after the first login.</p>
              <label className="block text-sm font-semibold text-[#42574a]">Delivery note<textarea required maxLength={4000} rows={3} aria-invalid={Boolean(deliveryFieldErrors.deliveryNote)} value={deliveryForm.deliveryNote} onChange={(event) => updateDeliveryField("deliveryNote", event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 outline-none focus:border-[#66816d]" placeholder="Summarize what is ready for review" />{deliveryFieldErrors.deliveryNote?.map((message) => <span key={message} className="mt-1 block text-xs font-medium text-rose-700">{message}</span>)}</label>
              {deliveryError && <p role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><span>{deliveryError}</span><button type="button" disabled={savingDelivery || !canSubmitDelivery} onClick={() => submitDelivery()} className="font-semibold underline disabled:opacity-50">Retry</button></p>}
              <button type="submit" disabled={savingDelivery || !canSubmitDelivery} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c] disabled:cursor-not-allowed disabled:opacity-50">{savingDelivery && <Spinner label="Submitting delivery" />}{savingDelivery ? "Submitting…" : "Submit to Admin"}</button>
              {sections.readiness.loading && <SectionLoading />}
              {sections.readiness.error && <SectionError message={sections.readiness.error} onRetry={() => loadSection("readiness")} />}
              {!sections.readiness.loading && !sections.readiness.error && !canSubmitDelivery && readiness?.reasons?.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-[#805a22]">{readiness.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
            </form>}
          </SectionRow>}

          <SectionRow title="Activity history">{sections.history.loading ? <SectionLoading /> : sections.history.error ? <SectionError message={sections.history.error} onRetry={() => loadSection("history")} /> : <details className="group rounded-xl bg-white px-4 shadow-sm ring-1 ring-[#e2e7dd]"><summary className="cursor-pointer list-none py-4 text-sm font-semibold text-[#365541]"><span className="group-open:hidden">Show history</span><span className="hidden group-open:inline">Hide history</span></summary>{timeline.length === 0 ? <p className="border-t border-[#edf0e9] py-4 text-sm text-[#718074]">No project activity yet.</p> : <ol className="timeline-list relative space-y-0 border-t border-[#edf0e9] py-4">{timeline.map((item, index) => <li key={item.id} style={{ "--item-index": index }} className="relative flex gap-3 pb-5 last:pb-0"><span aria-hidden="true" className={`relative mt-1 size-2.5 shrink-0 rounded-full ${item.type.startsWith("RISK") ? "bg-rose-500" : item.type === "PROJECT_STATUS_CHANGED" ? "bg-amber-500" : "bg-[#527b5a]"}`} /><div className="min-w-0"><p className="text-sm leading-6 text-[#354a3c]">{activityDescriptionForDisplay(item)}</p><p className="mt-1 text-xs text-[#718074]">{item.actorName} · {String(item.actorRole).toLowerCase()} · {formatDateTime(item.date)}</p></div></li>)}</ol>}</details>}</SectionRow>
        </div> : null}

        {riskModalOpen && <div className="modal-backdrop fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#17281e]/50 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingRisk) setRiskModalOpen(false); }}><div role="dialog" aria-modal="true" aria-labelledby="risk-modal-title" className="modal-panel my-auto w-full max-w-xl rounded-2xl bg-[#fbfcf9] p-5 shadow-2xl sm:p-6"><div className="mb-5 flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Project risk</p><h2 id="risk-modal-title" className="mt-1 text-xl font-semibold text-[#203a2d]">Add a risk</h2></div><button type="button" aria-label="Close risk form" disabled={savingRisk} onClick={() => setRiskModalOpen(false)} className="grid size-9 place-items-center rounded-lg border border-[#d7dfd4] text-[#526458] disabled:opacity-50">×</button></div><form onSubmit={async (event) => { await submitRisk(event); if (!actionError) setRiskModalOpen(false); }} className="space-y-4"><label className="block text-sm font-semibold text-[#42574a]">Title<input required maxLength={200} value={riskForm.title} onChange={(event) => setRiskForm({ ...riskForm, title: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal" placeholder="Briefly describe the risk" /></label><label className="block text-sm font-semibold text-[#42574a]">Severity<select value={riskForm.severity} onChange={(event) => setRiskForm({ ...riskForm, severity: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5"><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></label><label className="block text-sm font-semibold text-[#42574a]">Mitigation plan <span className="font-normal text-[#718074]">(optional)</span><textarea maxLength={2000} rows={3} value={riskForm.mitigationPlan} onChange={(event) => setRiskForm({ ...riskForm, mitigationPlan: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#d7dfd4] bg-white px-3 py-2.5 font-normal" placeholder="Optional next steps" /></label>{actionError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{actionError}</p>}<div className="flex justify-end gap-2 border-t border-[#e2e7dd] pt-4"><button type="button" disabled={savingRisk} onClick={() => setRiskModalOpen(false)} className="rounded-lg px-4 py-2 text-sm font-semibold text-[#526458]">Cancel</button><button type="submit" disabled={savingRisk} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingRisk && <Spinner label="Saving risk" />}{savingRisk ? "Adding…" : "Add risk"}</button></div></form></div></div>}
      </div>
    </main>
  );
}
