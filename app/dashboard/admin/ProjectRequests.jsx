"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";

const statuses = ["All", "Submitted", "Under Review", "Needs Clarification", "Quote Sent", "Quote Declined", "Quote Expired", "Paid and Ready to Start", "Accepted", "Rejected", "Refunded"];
const phases = ["Requirement Analysis", "Planning", "Design", "Development", "Testing", "Deployment", "Maintenance"];
const priorities = ["Must Have", "Should Have", "Nice to Have"];
const requestStatusStyles = {
  Submitted: "bg-sky-100 text-sky-800",
  "Under Review": "bg-amber-100 text-amber-800",
  "Needs Clarification": "bg-orange-100 text-orange-800",
  "Quote Sent": "bg-violet-100 text-violet-800",
  "Quote Declined": "bg-rose-100 text-rose-800",
  "Quote Expired": "bg-slate-100 text-slate-700",
  "Paid and Ready to Start": "bg-emerald-100 text-emerald-800",
  Accepted: "bg-emerald-100 text-emerald-800",
  Rejected: "bg-rose-100 text-rose-800",
  Refunded: "bg-slate-100 text-slate-700",
};
const taskEmpty = () => ({ title: "", description: "", sdlcPhase: "Requirement Analysis", assignedTo: [], priority: "Must Have", dueDate: "", requirementTitle: "" });
function defaultQuoteValidityDate() {
  const validityDate = new Date();
  validityDate.setUTCDate(validityDate.getUTCDate() + 7);
  return validityDate.toISOString().slice(0, 10);
}

const emptyQuote = () => {
  return { minPrice: "", maxPrice: "", finalPrice: "", deliveryDays: "", expectedEndDate: "", message: "", validityDate: defaultQuoteValidityDate(), validityDateTouched: false };
};

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

function formatMoney(value, currency) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${currency || "BDT"} ${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "—";
}

export function ProjectRequests({ employees }) {
  const [requests, setRequests] = useState([]);
  const [filter, setFilter] = useState("All");
  const [selectedId, setSelectedId] = useState("");
  const [responseMessage, setResponseMessage] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [quote, setQuote] = useState(emptyQuote);
  const [currency, setCurrency] = useState("BDT");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [employeeIds, setEmployeeIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRequests = useCallback(async (initial = false, nextFilter = filter) => {
    if (initial) setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/project-requests?status=${encodeURIComponent(nextFilter)}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project requests.");
      const nextRequests = result.requests || [];
      setRequests(nextRequests);
      setCurrency(result.currency || "BDT");
      if (selectedId && !nextRequests.some((request) => request._id === selectedId)) setSelectedId("");
    } catch (loadError) {
      setError(loadError.message || "Unable to load project requests.");
    } finally {
      setLoading(false);
    }
  }, [filter, selectedId]);

  useEffect(() => {
    const timer = setTimeout(() => loadRequests(true), 0);
    return () => clearTimeout(timer);
  }, [loadRequests]);

  const selected = requests.find((request) => request._id === selectedId);
  const quoteReady = quote.minPrice !== ""
    && quote.maxPrice !== ""
    && quote.finalPrice !== ""
    && Number.isFinite(Number(quote.minPrice))
    && Number.isFinite(Number(quote.maxPrice))
    && Number.isFinite(Number(quote.finalPrice))
    && Number(quote.minPrice) <= Number(quote.maxPrice)
    && Number(quote.finalPrice) > 0
    && Number(quote.finalPrice) >= Number(quote.minPrice)
    && Number(quote.finalPrice) <= Number(quote.maxPrice)
    && Boolean(quote.message.trim())
    && Boolean(quote.validityDate)
    && ((!quote.expectedEndDate && Number.isInteger(Number(quote.deliveryDays)) && Number(quote.deliveryDays) > 0) || (!quote.deliveryDays && Boolean(quote.expectedEndDate)));

  function selectRequest(request) {
    setSelectedId(request._id);
    setResponseMessage(request.adminResponseMessage || "");
    setAdminNotes(request.adminNotes || "");
    setQuote(request.status === "Quote Sent" && request.quote ? {
      minPrice: String(request.quote.minPrice ?? ""),
      maxPrice: String(request.quote.maxPrice ?? ""),
      finalPrice: String(request.quote.finalPrice ?? ""),
      deliveryDays: String(request.quote.deliveryDays ?? ""),
      expectedEndDate: request.quote.expectedEndDate ? new Date(request.quote.expectedEndDate).toISOString().slice(0, 10) : "",
      message: request.quote.message || "",
      validityDate: defaultQuoteValidityDate(),
      validityDateTouched: false,
    } : emptyQuote());
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate(request.expectedDeadline ? new Date(request.expectedDeadline).toISOString().slice(0, 10) : "");
    setEmployeeIds([]);
    setError("");
    setNotice("");
  }

  async function submitAction(action) {
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = { action, responseMessage, adminNotes };
      if (action === "Accepted") Object.assign(payload, { startDate, endDate, employeeIds });
      if (["Send Quote", "Edit Quote"].includes(action)) {
        const validityDate = quote.validityDateTouched ? quote.validityDate : defaultQuoteValidityDate();
        if (!quote.validityDateTouched) setQuote((current) => ({ ...current, validityDate }));
        Object.assign(payload, {
          quote: {
            minPrice: Number(quote.minPrice),
            maxPrice: Number(quote.maxPrice),
            finalPrice: Number(quote.finalPrice),
            ...(quote.deliveryDays ? { deliveryDays: Number(quote.deliveryDays) } : {}),
            ...(quote.expectedEndDate ? { expectedEndDate: quote.expectedEndDate } : {}),
            message: quote.message,
            validityDate,
          },
        });
      }
      const response = await fetch(`/api/admin/project-requests/${selected._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update the request.");
      setNotice(result.message || "Project request updated.");
      if (["Accepted", "Cancel and refund"].includes(action)) {
        window.dispatchEvent(new Event("project-pulse:payments-updated"));
      }
      await loadRequests(false);
    } catch (actionError) {
      setError(actionError.message || "Unable to update the request.");
    } finally {
      setSaving(false);
    }
  }

  async function saveNotes() {
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/project-requests/${selected._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminNotes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to save internal notes.");
      setNotice("Internal notes saved.");
      await loadRequests(false);
    } catch (saveError) {
      setError(saveError.message || "Unable to save internal notes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Intake</p><h2 className="mt-1 text-xl font-semibold">Project Requests</h2></div>
        <label className="text-sm font-medium text-slate-600">Filter by status<select value={filter} onChange={(event) => { setFilter(event.target.value); setSelectedId(""); loadRequests(true, event.target.value); }} className="ml-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-slate-800">{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
      </div>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadRequests(true)} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
      <div className="space-y-5">
        <div>
          {loading ? <div className="space-y-2"><Skeleton className="h-12 rounded-lg" /><Skeleton className="h-20 rounded-lg" /><Skeleton className="h-20 rounded-lg" /></div> : requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-5 py-10 text-center"><p className="font-semibold text-slate-700">No matching requests</p><p className="mt-1 text-sm text-slate-500">New client submissions will appear here.</p></div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-220 border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3 font-semibold">Client</th><th className="px-3 py-3 font-semibold">Request</th><th className="px-3 py-3 font-semibold">Type</th><th className="px-3 py-3 font-semibold">Deadline</th><th className="px-3 py-3 font-semibold">Quote / payment</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3 font-semibold">Submitted</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{requests.map((request) => <tr key={request._id} onClick={() => selectRequest(request)} className={`cursor-pointer transition hover:bg-emerald-50/60 ${selectedId === request._id ? "bg-emerald-50" : "bg-white"}`}><td className="px-3 py-3 font-medium text-slate-800">{request.clientInfo?.name || "Unknown client"}</td><td className="px-3 py-3 font-semibold text-slate-800">{request.title}</td><td className="px-3 py-3 text-slate-600">{request.projectType}</td><td className="px-3 py-3 text-slate-600">{formatDate(request.expectedDeadline)}</td><td className="px-3 py-3 text-slate-600">{request.quote ? formatMoney(request.quote.finalPrice, request.quote.currency) : "No quote"}{request.status === "Paid and Ready to Start" && <span className="mt-1 block w-fit rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Paid in full</span>}</td><td className="px-3 py-3"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${requestStatusStyles[request.status] || "bg-slate-100 text-slate-700"}`}>{request.status}</span></td><td className="px-3 py-3 text-slate-600">{formatDate(request.createdAt)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>

        {selected ? (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Request details</p><h3 className="mt-1 text-lg font-semibold text-slate-900">{selected.title}</h3><p className="mt-1 text-sm text-slate-500">{selected.clientInfo?.name} · {selected.clientInfo?.email}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${requestStatusStyles[selected.status] || "bg-slate-100 text-slate-700"}`}>{selected.status}</span></div>
            <p className="text-sm leading-6 text-slate-700">{selected.description}</p>
            <div className="grid grid-cols-2 gap-3 text-sm"><div><span className="block text-xs text-slate-500">Project type</span><span className="font-medium text-slate-800">{selected.projectType}</span></div><div><span className="block text-xs text-slate-500">Expected deadline</span><span className="font-medium text-slate-800">{formatDate(selected.expectedDeadline)}</span></div></div>
            <div><p className="mb-2 text-sm font-semibold text-slate-800">Requirements</p><div className="max-h-52 space-y-2 overflow-y-auto">{(selected.requirements || []).map((requirement, index) => <article key={`${requirement.title}-${index}`} className="rounded-lg border border-slate-200 bg-white p-3"><div className="flex flex-wrap items-start justify-between gap-2"><h4 className="text-sm font-semibold text-slate-800">{requirement.title}</h4><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{requirement.priority}</span></div><p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600">{requirement.details}</p></article>)}</div></div>
            {selected.clientResponseMessage && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"><span className="font-semibold">Client response: </span>{selected.clientResponseMessage}</p>}
            {selected.quote && <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm"><p className="font-semibold text-slate-800">Latest quote</p><p className="mt-1 text-slate-700">Estimated: {formatMoney(selected.quote.minPrice, selected.quote.currency)} – {formatMoney(selected.quote.maxPrice, selected.quote.currency)} · Final: {formatMoney(selected.quote.finalPrice, selected.quote.currency)}</p><p className="mt-1 text-slate-600">Valid through {formatDate(selected.quote.validityDate)} · {selected.quote.deliveryDays ? `About ${selected.quote.deliveryDays} days` : selected.quote.expectedEndDate ? `By ${formatDate(selected.quote.expectedEndDate)}` : "Delivery timing not set"}</p><p className="mt-2 whitespace-pre-wrap text-slate-600">{selected.quote.message}</p>{selected.status === "Paid and Ready to Start" && <span className="mt-2 inline-flex rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">Paid in full · {formatMoney(selected.quote.finalPrice, selected.quote.currency)}</span>}</div>}
            <label className="block text-sm font-medium text-slate-700">Message to client<textarea maxLength={2000} rows={2} value={responseMessage} onChange={(event) => setResponseMessage(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-emerald-600" placeholder="Shown to the client for clarification, rejection, or request updates" /></label>
            <label className="block text-sm font-medium text-slate-700">Internal admin notes<textarea maxLength={4000} rows={2} value={adminNotes} onChange={(event) => setAdminNotes(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal outline-none focus:border-emerald-600" placeholder="Only administrators can see this" /></label>
            <button type="button" disabled={saving} onClick={saveNotes} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">{saving ? "Saving…" : "Save internal notes"}</button>
            {["Submitted", "Under Review", "Needs Clarification", "Quote Sent", "Quote Declined", "Quote Expired"].includes(selected.status) && <div className="space-y-3 rounded-lg border border-violet-100 bg-white p-4">
              <h4 className="text-sm font-semibold text-slate-800">Prepare a quote <span className="font-normal text-slate-500">({currency})</span></h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm font-medium text-slate-700">Estimated minimum<input type="number" min="0" step="0.01" value={quote.minPrice} onChange={(event) => setQuote((current) => ({ ...current, minPrice: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
                <label className="text-sm font-medium text-slate-700">Estimated maximum<input type="number" min="0.01" step="0.01" value={quote.maxPrice} onChange={(event) => setQuote((current) => ({ ...current, maxPrice: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
                <label className="text-sm font-medium text-slate-700">Final amount<input type="number" min="0.01" step="0.01" value={quote.finalPrice} onChange={(event) => setQuote((current) => ({ ...current, finalPrice: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Estimated delivery time (days)<input type="number" min="1" max="3650" step="1" value={quote.deliveryDays} onChange={(event) => setQuote((current) => ({ ...current, deliveryDays: event.target.value, expectedEndDate: event.target.value ? "" : current.expectedEndDate }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label><label className="text-sm font-medium text-slate-700">Or expected end date<input type="date" value={quote.expectedEndDate} onChange={(event) => setQuote((current) => ({ ...current, expectedEndDate: event.target.value, deliveryDays: event.target.value ? "" : current.deliveryDays }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label></div>
              <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Quote valid through<input required type="date" value={quote.validityDate} onChange={(event) => setQuote((current) => ({ ...current, validityDate: event.target.value, validityDateTouched: true }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label><p className="self-end text-xs leading-5 text-slate-500">Defaults to 7 days from sending. The quote remains valid through the selected date.</p></div>
              <label className="block text-sm font-medium text-slate-700">Message to the client<textarea maxLength={2000} rows={3} value={quote.message} onChange={(event) => setQuote((current) => ({ ...current, message: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" placeholder="Explain what is included or any important details" /></label>
              {Number(quote.minPrice) > Number(quote.maxPrice) && quote.maxPrice !== "" && <p role="alert" className="text-sm text-rose-700">Maximum price must be at least the minimum.</p>}
              {quote.finalPrice !== "" && (Number(quote.finalPrice) < Number(quote.minPrice) || Number(quote.finalPrice) > Number(quote.maxPrice)) && <p role="alert" className="text-sm text-rose-700">Final amount must be inside the estimated range.</p>}
              <button type="button" disabled={saving || !quoteReady} onClick={() => submitAction(selected.status === "Quote Sent" ? "Edit Quote" : "Send Quote")} className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50">{saving && <Spinner label="Saving quote" />}{saving ? "Saving…" : selected.status === "Quote Sent" ? "Update quote" : "Send quote to client"}</button>
            </div>}
            {["Submitted", "Under Review", "Needs Clarification", "Quote Sent", "Quote Declined", "Quote Expired"].includes(selected.status) && <div className="flex flex-wrap gap-2">
              {["Submitted", "Needs Clarification", "Quote Declined", "Quote Expired"].includes(selected.status) && <button type="button" disabled={saving} onClick={() => submitAction("Under Review")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">Mark under review</button>}
              {["Submitted", "Under Review"].includes(selected.status) && <button type="button" disabled={saving || !responseMessage.trim()} onClick={() => submitAction("Needs Clarification")} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 disabled:opacity-50">{saving && <Spinner label="Updating request" />}Ask for clarification</button>}
              {!["Accepted", "Rejected"].includes(selected.status) && <button type="button" disabled={saving || !responseMessage.trim()} onClick={() => submitAction("Rejected")} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800 disabled:opacity-50">Reject with reason</button>}
            </div>}
            {selected.status === "Quote Sent" && <button type="button" disabled={saving} onClick={() => submitAction("Withdraw Quote")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Withdraw quote</button>}
            {selected.status === "Paid and Ready to Start" && <>
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">Paid in full · {formatMoney(selected.quote?.finalPrice, selected.quote?.currency)}</p>
              <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Project start date<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label><label className="text-sm font-medium text-slate-700">Project end date<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label></div>
              <fieldset><legend className="mb-2 text-sm font-semibold text-slate-700">Employees to assign</legend><div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">{(employees || []).length === 0 ? <p className="px-2 py-1 text-xs text-slate-500">No employees are available.</p> : employees.map((employee) => <label key={employee._id} className="flex items-center gap-2 rounded px-2 py-1 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" checked={employeeIds.includes(employee._id)} onChange={() => setEmployeeIds((current) => current.includes(employee._id) ? current.filter((id) => id !== employee._id) : [...current, employee._id])} />{employee.name}</label>)}</div></fieldset>
              <div className="flex flex-wrap gap-2"><button type="button" disabled={saving || !startDate || !endDate} onClick={() => submitAction("Accepted")} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{saving ? "Working…" : "Create project"}</button>{selected.refundPending ? <p className="self-center text-xs text-amber-800">Refund pending; complete it in Payments before taking another action.</p> : <button type="button" disabled={saving} onClick={() => submitAction("Cancel and refund")} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800 disabled:opacity-50">Cancel and refund</button>}</div>
            </>}
            {selected.adminHistory?.length > 0 && <details className="rounded-lg border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-slate-700">Admin request history</summary><ol className="mt-3 space-y-2">{selected.adminHistory.map((entry) => <li key={entry._id} className="border-l-2 border-emerald-300 pl-3"><p className="text-sm text-slate-700">{entry.description}</p><p className="mt-1 text-xs text-slate-500">{formatDate(entry.createdAt)}</p></li>)}</ol></details>}
          </div>
        ) : <div className="grid min-h-52 place-items-center rounded-xl border border-dashed border-slate-300 px-5 text-center text-sm text-slate-500">Select a request to review its details and requirements.</div>}
      </div>
    </section>
  );
}

export function PaymentsRow() {
  const [payments, setPayments] = useState([]);
  const [totals, setTotals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const [notice, setNotice] = useState("");

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/payments", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load payment records.");
      setPayments(result.payments || []);
      setTotals(result.totals || []);
    } catch (loadError) {
      setError(loadError.message || "Unable to load payment records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadPayments, 0);
    const refresh = () => loadPayments();
    window.addEventListener("project-pulse:payments-updated", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("project-pulse:payments-updated", refresh);
    };
  }, [loadPayments]);

  async function markRefunded(payment) {
    setSavingId(payment.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/payments/${payment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "Mark Refunded" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to update the refund.");
      setNotice(result.message || "Payment marked as refunded.");
      await loadPayments();
    } catch (actionError) {
      setError(actionError.message || "Unable to update the refund.");
    } finally {
      setSavingId("");
    }
  }

  return (
    <section className="mt-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Payment records</p><h2 className="mt-1 text-xl font-semibold text-slate-900">Payments</h2></div>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={loadPayments} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
      {totals.length > 0 && <div className="mb-4 grid gap-3 sm:grid-cols-2">{totals.map((total) => <div key={total.currency} className="rounded-xl bg-slate-50 p-4 text-sm"><p className="font-semibold text-slate-800">{total.currency} totals</p><div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-slate-600"><span>Paid: <strong className="text-emerald-800">{formatMoney(total.paid, total.currency)}</strong></span><span>Refunded: <strong className="text-slate-800">{formatMoney(total.refunded, total.currency)}</strong></span></div></div>)}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-160 border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3 font-semibold">Client</th><th className="px-3 py-3 font-semibold">Request or project</th><th className="px-3 py-3 font-semibold">Amount</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3 font-semibold">Date</th><th className="px-3 py-3 font-semibold">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan={6} className="px-4 py-8"><Skeleton className="h-8 rounded-lg" /></td></tr> : payments.length ? payments.map((payment) => <tr key={payment.id}>
              <td className="px-3 py-3 font-medium text-slate-800">{payment.client?.name || "Unknown client"}<span className="block text-xs font-normal text-slate-500">{payment.client?.email || ""}</span></td>
              <td className="px-3 py-3 text-slate-700">{payment.projectName || payment.requestTitle || "Project request"}</td>
              <td className="px-3 py-3 font-medium text-slate-800">{formatMoney(payment.amount, payment.currency)}</td>
              <td className="px-3 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${payment.status === "Paid" ? "bg-emerald-100 text-emerald-800" : payment.status === "Refund Pending" ? "bg-amber-100 text-amber-800" : payment.status === "Refunded" ? "bg-slate-100 text-slate-700" : "bg-sky-100 text-sky-800"}`}>{payment.status}</span></td>
              <td className="px-3 py-3 text-slate-600">{formatDate(payment.date)}</td>
              <td className="px-3 py-3">{payment.status === "Refund Pending" ? <button type="button" disabled={savingId === payment.id} onClick={() => markRefunded(payment)} className="whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-50">{savingId === payment.id ? "Saving…" : "Mark refunded"}</button> : <span className="text-slate-400">—</span>}</td>
            </tr>) : <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No payment records yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {payments.some((payment) => payment.status === "Refund Pending") && <p className="mt-3 text-xs leading-5 text-amber-800">Refunds marked as pending must be completed from the SSLCommerz merchant panel before you mark them refunded.</p>}
    </section>
  );
}

export function ProjectTaskManager({ project, employees }) {
  const [expanded, setExpanded] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(taskEmpty);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/projects/${project._id}/tasks`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project tasks.");
      setData(result);
    } catch (loadError) {
      setError(loadError.message || "Unable to load project tasks.");
    } finally {
      setLoading(false);
    }
  }, [project._id]);

  async function createTask(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/projects/${project._id}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to create task.");
      setForm(taskEmpty());
      setNotice("Task created and added to the project activity.");
      await loadTasks();
    } catch (createError) {
      setError(createError.message || "Unable to create task.");
    } finally {
      setSaving(false);
    }
  }

  function toggleEmployee(id) {
    setForm((current) => ({ ...current, assignedTo: current.assignedTo.includes(id) ? current.assignedTo.filter((item) => item !== id) : [...current.assignedTo, id] }));
  }

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <button type="button" aria-expanded={expanded} onClick={() => { const nextExpanded = !expanded; setExpanded(nextExpanded); if (nextExpanded) loadTasks(); }} className="text-sm font-semibold text-emerald-800 hover:text-emerald-950">{expanded ? "Hide tasks and requirements" : "Manage tasks and client requirements"}</button>
      {expanded && <div className="mt-4 space-y-5">
        <div className="space-y-4">
          <div><h4 className="text-sm font-semibold text-slate-800">Client requirements</h4>{data?.requirements?.length ? <div className="mt-2 space-y-2">{data.requirements.map((requirement, index) => <div key={`${requirement.title}-${index}`} className="rounded-lg bg-slate-50 p-3"><div className="flex justify-between gap-2 text-sm font-medium text-slate-800"><span>{requirement.title}</span><span className="text-xs text-slate-500">{requirement.priority}</span></div><p className="mt-1 text-sm leading-5 text-slate-600">{requirement.details}</p></div>)}</div> : <p className="mt-2 text-sm text-slate-500">No linked client request requirements.</p>}</div>
          <div><h4 className="text-sm font-semibold text-slate-800">Project tasks</h4>{loading ? <Skeleton className="mt-2 h-24 rounded-lg" /> : data?.tasks?.length ? <div className="mt-2 space-y-2">{data.tasks.map((task) => <article key={task._id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><h5 className="text-sm font-semibold text-slate-800">{task.title}</h5><span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{task.status}</span></div><p className="mt-1 text-xs text-slate-500">{task.sdlcPhase} · {task.priority} · Due {formatDate(task.dueDate)}</p>{task.sourceRequirementTitle && <p className="mt-1 text-xs font-medium text-emerald-700">Requirement: {task.sourceRequirementTitle}</p>}<p className="mt-2 text-sm leading-5 text-slate-600">{task.description}</p><p className="mt-2 text-xs text-slate-500">Assigned: {task.assignees?.map((employee) => employee.name).join(", ") || "—"}</p></article>)}</div> : !loading && <p className="mt-2 text-sm text-slate-500">No tasks created yet.</p>}</div>
        </div>
        <form onSubmit={createTask} className="space-y-3 rounded-xl bg-slate-50 p-4">
          <h4 className="text-sm font-semibold text-slate-800">Brief a new task</h4>
          <label className="block text-sm font-medium text-slate-700">Task title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" /></label>
          <label className="block text-sm font-medium text-slate-700">Instructions for employees<textarea required maxLength={4000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal" /></label>
          <label className="block text-sm font-medium text-slate-700">Based on client requirement<select value={form.requirementTitle} onChange={(event) => setForm({ ...form, requirementTitle: event.target.value, title: form.title || event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"><option value="">Optional</option>{(data?.requirements || []).map((requirement, index) => <option key={`${requirement.title}-${index}`}>{requirement.title}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">SDLC phase<select value={form.sdlcPhase} onChange={(event) => setForm({ ...form, sdlcPhase: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">{phases.map((phase) => <option key={phase}>{phase}</option>)}</select></label><label className="text-sm font-medium text-slate-700">Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">{priorities.map((priority) => <option key={priority}>{priority}</option>)}</select></label></div>
          <label className="block text-sm font-medium text-slate-700">Due date<input required type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
          <fieldset><legend className="mb-1 text-sm font-medium text-slate-700">Assign project employees</legend><div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">{(project.employees || []).length === 0 ? <p className="text-xs text-slate-500">Assign employees to this project first.</p> : (project.employees || []).map((employee) => <label key={employee._id} className="flex items-center gap-2 px-1 py-1 text-sm text-slate-700"><input type="checkbox" checked={form.assignedTo.includes(employee._id)} onChange={() => toggleEmployee(employee._id)} />{employee.name}</label>)}</div></fieldset>
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}<button type="button" onClick={loadTasks} className="ml-2 font-semibold underline">Retry</button></p>}{notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
          <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
          <button type="submit" disabled={saving || !form.assignedTo.length} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{saving && <Spinner label="Creating task" />}{saving ? "Creating…" : "Create task"}</button>
        </form>
      </div>}
    </div>
  );
}