"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../../../components/UiEffects";

function TaskSkeleton() {
  return <div aria-label="Loading assigned tasks" className="space-y-3">{[1, 2].map((item) => <Skeleton key={item} className="h-28 rounded-xl" />)}</div>;
}

export default function EmployeeTasks({ projectId, onTasksChanged }) {
  const [tasks, setTasks] = useState([]);
  const [notes, setNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTasks = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/employee/projects/${projectId}/tasks`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load your tasks.");
      setTasks(result.tasks || []);
      setNotes(Object.fromEntries((result.tasks || []).map((task) => [task._id, task.progressNote || ""])));
    } catch (loadError) {
      setError(loadError.message || "Unable to load your tasks.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    const timer = setTimeout(() => loadTasks(true), 0);
    return () => clearTimeout(timer);
  }, [loadTasks]);

  async function saveTask(task) {
    setSavingId(task._id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/employee/projects/${projectId}/tasks`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: task._id, status: task.status, progressNote: notes[task._id] || "" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update the task.");
      setNotice("Task progress saved.");
      setTasks((current) => current.map((item) => item._id === task._id ? { ...item, progressNote: notes[task._id] || "" } : item));
      return true;
    } catch (saveError) {
      setError(saveError.message || "Unable to update the task.");
      return false;
    } finally {
      setSavingId("");
    }
  }

  return (
    <div className="rounded-2xl bg-white shadow-sm ring-1 ring-[#e2e7dd]">
      {error && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadTasks(true)} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 sm:p-5"><span><span className="block text-xs font-bold uppercase tracking-[0.14em] text-[#66816d]">Work brief</span><span className="mt-1 block text-sm text-[#526458]">{loading ? "Loading assigned work…" : tasks.length ? `${tasks.length} assigned ${tasks.length === 1 ? "task" : "tasks"}` : "No tasks assigned"}</span></span><span aria-hidden="true" className="grid size-9 place-items-center rounded-lg border border-[#d7dfd4] text-[#526458] transition-transform group-open:rotate-180">⌄</span></summary>
        <div className="space-y-3 border-t border-[#edf0e9] p-4 sm:p-5">
          {loading ? <TaskSkeleton /> : tasks.length === 0 ? <p className="rounded-xl border border-dashed border-[#cbd6c9] px-4 py-6 text-center text-sm text-[#718074]">Your assigned work will appear here.</p> : tasks.map((task) => <article key={task._id} className="rounded-xl border border-[#e2e7dd] p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-[#203a2d]">{task.title}</h3><p className="mt-1 text-xs text-[#718074]">{task.sdlcPhase} · Due {new Date(task.dueDate).toLocaleDateString()}</p></div><span className="rounded-full bg-[#f3f5ef] px-2.5 py-1 text-xs font-semibold text-[#526458]">{task.priority}</span></div>
            <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-[#52735c]">Read instructions</summary><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#526458]">{task.description}</p></details>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><div className="inline-flex rounded-lg bg-[#f3f5ef] p-1" role="group" aria-label={`Status for ${task.title}`}>{["To Do", "In Progress", "Done"].map((status) => <button key={status} type="button" aria-pressed={task.status === status} onClick={() => setTasks((current) => current.map((item) => item._id === task._id ? { ...item, status } : item))} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${task.status === status ? "bg-white text-[#214b3a] shadow-sm" : "text-[#718074] hover:text-[#354a3c]"}`}>{status}</button>)}</div><button type="button" disabled={savingId === task._id} onClick={async () => { const saved = await saveTask(task); if (saved) { await loadTasks(); await onTasksChanged?.(); } }} className="inline-flex items-center gap-2 rounded-lg bg-[#214b3a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#18392c] disabled:opacity-50">{savingId === task._id && <Spinner label="Saving task" />}{savingId === task._id ? "Saving…" : "Save update"}</button></div>
            <details className="mt-3 border-t border-[#edf0e9] pt-3"><summary className="cursor-pointer text-xs font-semibold text-[#718074]">Add a progress note</summary><label className="mt-2 block text-xs font-medium text-[#526458]">Progress note<input maxLength={500} value={notes[task._id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [task._id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm font-normal" placeholder="Brief update for the project history" /></label></details>
          </article>)}
        </div>
      </details>
    </div>
  );
}