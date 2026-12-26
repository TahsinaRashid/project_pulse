"use client";

import { CountUp } from "./UiEffects";

const plainStepNames = {
  "Requirement Analysis": "Understanding your needs",
  Planning: "Planning the work",
  Design: "Designing the look and flow",
  Development: "Building the product",
  Testing: "Checking quality",
  Deployment: "Going live",
  Maintenance: "Support and care",
};

const plainStepNotes = {
  Completed: "This step is done",
  "In Progress": "We are working on this now",
  "Not Started": "Coming up next",
};

export function SectionRow({ eyebrow, title, description, action, children, className = "" }) {
  return (
    <section className={`border-t border-[#e2e7dd] py-7 sm:py-9 ${className}`}>
      {(eyebrow || title || description || action) && <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">{eyebrow}</p>}
          {title && <h2 className="mt-1 text-xl font-semibold text-[#203a2d] sm:text-2xl">{title}</h2>}
          {description && <p className="mt-1 max-w-2xl text-sm leading-6 text-[#718074]">{description}</p>}
        </div>
        {action}
      </div>}
      {children}
    </section>
  );
}

export function Reveal({ children, index = 0, className = "" }) {
  return <div data-reveal style={{ "--reveal-delay": `${Math.min(index, 5) * 55}ms` }} className={className}>{children}</div>;
}

export function ProgressBar({ value = 0, label = "Project progress", large = false }) {
  const progress = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className={`${large ? "text-sm" : "text-xs"} font-semibold text-[#526458]`}>{label}</span>
        <span className={`${large ? "text-3xl sm:text-4xl" : "text-lg"} font-bold tabular-nums text-[#214b3a]`}><CountUp value={progress} duration={720} />%</span>
      </div>
      <div className={`${large ? "h-3" : "h-2"} overflow-hidden rounded-full bg-[#e6ebe3]`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <div className="h-full rounded-full bg-[#527b5a] transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}

export function StepperPlain({ phases = [], progressPercent = 0 }) {
  const completed = phases.filter((phase) => phase.status === "Completed").length;
  const current = phases.find((phase) => phase.status === "In Progress");
  const currentName = current ? plainStepNames[current.name] || "Making progress" : completed === 7 ? "All steps are complete" : "Getting ready to begin";

  return (
    <div className="mt-5">
      <p className="text-sm font-semibold text-[#354a3c]">{completed === 7 ? "Your project is ready for its next step." : `Right now we are ${currentName.toLowerCase()}.`}</p>
      <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {phases.map((phase, index) => {
          const label = plainStepNames[phase.name] || "Project step";
          const status = plainStepNotes[phase.status] || plainStepNotes["Not Started"];
          const tone = phase.status === "Completed" ? "border-[#cfe0ce] bg-[#edf4eb]" : phase.status === "In Progress" ? "border-[#efcfaa] bg-[#fbf2e7]" : "border-[#e4e8e1] bg-[#fafbf8]";
          return <li key={phase.name} className={`flex min-w-0 gap-3 rounded-xl border p-3 transition-colors duration-300 ${tone}`}>
            <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${phase.status === "Completed" ? "bg-[#527b5a] text-white" : phase.status === "In Progress" ? "bg-[#e7a06d] text-white" : "bg-white text-[#839087] ring-1 ring-[#dce3da]"}`}>{phase.status === "Completed" ? "✓" : index + 1}</span>
            <span className="min-w-0"><span className="block text-sm font-semibold leading-5 text-[#354a3c]">{label}</span><span className="mt-0.5 block text-xs leading-4 text-[#718074]">{status}</span></span>
          </li>;
        })}
      </ol>
      {progressPercent >= 100 && <p className="sr-only">All seven project steps are complete.</p>}
    </div>
  );
}

export function HealthBadge({ score, status, friendly = false }) {
  const value = Math.max(0, Math.min(100, Number(score) || 0));
  const state = status === "COMPLETED"
    ? { label: "Completed", tone: "bg-sky-100 text-sky-800", dot: "bg-sky-600" }
    : value >= 80
    ? { label: "On track", tone: "bg-[#eaf2e8] text-[#315d3b]", dot: "bg-[#4b8b5a]" }
    : value >= 60
      ? { label: "At risk", friendlyLabel: "Needs a little attention", tone: "bg-[#fbf0df] text-[#805a22]", dot: "bg-[#d09134]" }
      : { label: "Critical", friendlyLabel: "Delayed", tone: "bg-[#f8e9e7] text-[#8b3e39]", dot: "bg-[#c65b53]" };
  return <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${state.tone}`}><span className={`size-2 rounded-full ${state.dot}`} />{friendly ? state.friendlyLabel || state.label : state.label}</span>;
}

export function activityDescriptionForDisplay(activity) {
  if (activity.type === "SDLC_PHASE_UPDATED") return "A project step was updated.";
  return (activity.description || "")
    .replace(/\s*\(\s*\d+(?:\.\d+)?\s*\/\s*(?:5|100)(?:\s+[^)]*)?\s*\)/gi, "")
    .replace(/\b\d+(?:\.\d+)?\s*\/\s*(?:5|100)\b/gi, "")
    .trim();
}

export function StatChip({ label, value, note, tone = "green" }) {
  const tones = {
    green: "text-[#315d3b] bg-[#edf4eb]",
    amber: "text-[#805a22] bg-[#fbf0df]",
    rose: "text-[#8b3e39] bg-[#f8e9e7]",
    neutral: "text-[#42574a] bg-white",
  };
  return <div data-reveal className={`min-w-0 flex-1 rounded-xl px-4 py-3 ring-1 ring-black/5 ${tones[tone] || tones.green}`}>
    <p className="text-xs font-semibold leading-4 opacity-80">{label}</p>
    <p className="mt-1 text-2xl font-bold tabular-nums"><CountUp value={Number.parseInt(value, 10) || 0} duration={620} /></p>
    {note && <p className="mt-0.5 text-xs leading-4 opacity-75">{note}</p>}
  </div>;
}