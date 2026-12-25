"use client";

const statusStyles = {
  "Not Started": "border-slate-200 bg-slate-50 text-slate-600",
  "In Progress": "border-amber-200 bg-amber-50 text-amber-800",
  Completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

export default function SdlcProgress({ phases = [], progressPercent = 0, editable = false, onPhaseChange }) {
  const completed = phases.filter((phase) => phase.status === "Completed").length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-label="SDLC progress">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-base font-semibold text-slate-900">SDLC progress</h2><p className="mt-1 text-sm text-slate-500">{completed} of 7 phases completed</p></div>
        <p className="text-2xl font-bold text-emerald-800">{progressPercent}%</p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Overall SDLC progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}>
        <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${progressPercent}%` }} />
      </div>
      <ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {phases.map((phase) => (
          <li key={phase.name} className={`min-w-0 rounded-xl border p-3 ${statusStyles[phase.status] || statusStyles["Not Started"]}`}>
            <div className="flex items-start justify-between gap-2"><h3 className="text-sm font-semibold leading-5">{phase.name}</h3><span className="shrink-0 text-xs font-bold">{phase.progressPercent}%</span></div>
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