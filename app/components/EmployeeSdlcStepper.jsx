"use client";

import { ProgressBar } from "./DashboardPrimitives";

const statusTone = {
  "Not Started": "bg-slate-100 text-slate-600",
  "In Progress": "bg-[#fbf0df] text-[#805a22]",
  Completed: "bg-[#eaf2e8] text-[#315d3b]",
};

export default function EmployeeSdlcStepper({ phases = [], progressPercent = 0, editable = false, onPhaseChange }) {
  const completed = phases.filter((phase) => phase.status === "Completed").length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-[#203a2d]">SDLC progress</h2><p className="mt-1 text-sm text-[#718074]">{completed} of 7 phases completed</p></div>
        <p className="text-2xl font-bold text-[#214b3a]">{progressPercent}%</p>
      </div>
      <div className="mt-3"><ProgressBar value={progressPercent} label="Overall project progress" /></div>
      {editable && <p className="mt-3 text-xs leading-5 text-[#718074]">Phase progress and notes are included when you submit this week’s check-in.</p>}
      <ol className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {phases.map((phase, index) => (
          <li key={phase.name} className={`min-w-0 rounded-xl border p-3 transition duration-200 ${phase.status === "Completed" ? "border-[#cfe0ce] bg-[#f1f6ef]" : phase.status === "In Progress" ? "border-[#ecd6b6] bg-[#fffaf2]" : "border-[#e2e7dd] bg-white"}`}>
            <div className="flex items-start justify-between gap-2"><span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold transition duration-200 ${phase.status === "Completed" ? "bg-[#527b5a] text-white" : "bg-white text-[#526458] ring-1 ring-[#dce3da]"}`}>{phase.status === "Completed" ? "✓" : index + 1}</span><span className="text-sm font-bold tabular-nums text-[#354a3c]">{phase.progressPercent}%</span></div>
            <h3 className="mt-3 min-h-10 text-sm font-semibold leading-5 text-[#354a3c]">{phase.name}</h3>
            <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-semibold leading-4 ${statusTone[phase.status] || statusTone["Not Started"]}`}>{phase.status}</span>
            {phase.notes && <p className="mt-2 line-clamp-3 wrap-break-word text-xs leading-5 text-[#718074]">{phase.notes}</p>}
            {editable && <details className="mt-3 border-t border-[#e2e7dd] pt-2">
              <summary className="cursor-pointer text-xs font-semibold text-[#52735c]">Edit step</summary>
              <div className="mt-2 space-y-3">
                <label className="block text-xs font-medium text-[#526458]">Progress: {phase.progressPercent}%<input aria-label={`${phase.name} progress`} type="range" min="0" max="100" step="1" value={phase.progressPercent} onChange={(event) => onPhaseChange(phase.name, "progressPercent", Number(event.target.value))} className="mt-1 block w-full accent-[#527b5a]" /></label>
                <label className="block text-xs font-medium text-[#526458]">Note<textarea aria-label={`${phase.name} note`} maxLength={2000} rows={2} value={phase.notes || ""} onChange={(event) => onPhaseChange(phase.name, "notes", event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-[#d7dfd4] bg-white px-2 py-1.5 text-xs font-normal" placeholder="Brief phase update" /></label>
              </div>
            </details>}
          </li>
        ))}
      </ol>
    </div>
  );
}
