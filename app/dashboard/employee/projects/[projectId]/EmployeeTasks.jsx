"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../../../components/UiEffects";

function TaskSkeleton() {
  return <div aria-label="Loading assigned tasks" className="space-y-3">{[1, 2].map((item) => <Skeleton key={item} className="h-28 rounded-xl" />)}</div>;
}

export default function EmployeeTasks({ projectId }) {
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
    } catch (saveError) {
      setError(saveError.message || "Unable to update the task.");
    } finally {
      setSavingId("");
    }
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <div className="mb-4"><h2 className="text-lg font-semibold">My assigned tasks</h2><p className="mt-1 text-sm text-slate-500">Task instructions and updates for this project.</p></div>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadTasks(true)} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
      {loading ? <TaskSkeleton /> : tasks.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No tasks are assigned to you on this project.</div> : (
        <div className="space-y-3">{tasks.map((task) => <article key={task._id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold text-slate-900">{task.title}</h3><p className="mt-1 text-xs text-slate-500">{task.sdlcPhase} · {task.priority} · Due {new Date(task.dueDate).toLocaleDateString()}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{task.status}</span></div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{task.description}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]"><label className="text-sm font-medium text-slate-700">Status<select value={task.status} onChange={(event) => setTasks((current) => current.map((item) => item._id === task._id ? { ...item, status: event.target.value } : item))} className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2"><option>To Do</option><option>In Progress</option><option>Done</option></select></label><label className="text-sm font-medium text-slate-700">Progress note <span className="font-normal text-slate-500">(500 characters max)</span><input maxLength={500} value={notes[task._id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [task._id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-normal" placeholder="Brief update for the project timeline" /></label></div>
          <button type="button" disabled={savingId === task._id} onClick={() => saveTask(task)} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{savingId === task._id && <Spinner label="Saving task" />}{savingId === task._id ? "Saving…" : "Save progress"}</button>
        </article>)}</div>
      )}
    </section>
  );
}