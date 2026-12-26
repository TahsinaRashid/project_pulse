"use client";

const statusStyles = {
  "Not Started": "border-slate-200 bg-slate-50 text-slate-600",
  "In Progress": "border-amber-200 bg-amber-50 text-amber-800",
  Completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

export default function SdlcProgress({ phases = [], editable = false, onPhaseChange }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-label="SDLC progress">
      <h2 className="text-base font-semibold text-slate-900">Project steps</h2>
      <ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {phases.map((phase) => (
          <li key={phase.name} className={`min-w-0 rounded-xl border p-3 ${statusStyles[phase.status] || statusStyles["Not Started"]}`}>
            <div className="flex items-start justify-between gap-2"><h3 className="text-sm font-semibold leading-5">{phase.name}</h3>{editable && <span className="shrink-0 text-xs font-bold">{phase.progressPercent}%</span>}</div>
            <p className="mt-1 text-xs font-medium">{phase.status}</p>
            {editable ? (
              <div className="mt-3 space-y-2">
                <label className="block text-xs font-medium">Progress: {phase.progressPercent}%<input type="range" min="0" max="100" step="1" value={phase.progressPercent} onChange={(event) => onPhaseChange(phase.name, "progressPercent", Number(event.target.value))} className="mt-1 block w-full accent-emerald-700" /></label>
                <label className="block text-xs font-medium">Phase note<textarea maxLength={2000} rows={2} value={phase.notes || ""} onChange={(event) => onPhaseChange(phase.name, "notes", event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-800" placeholder="Progress notes shared with the project team" /></label>
              </div>
            ) : <p className="mt-2 min-h-9 whitespace-pre-wrap break-words text-xs leading-5">{phase.notes || "No phase notes yet."}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}