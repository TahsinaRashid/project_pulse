"use client";

import { useCallback, useEffect, useState } from "react";
import { Skeleton, Spinner, Toast } from "../../components/UiEffects";
import { SectionRow } from "../../components/DashboardPrimitives";
import { demoPaymentProviders } from "../../../lib/paymentProviders";

const projectTypes = ["Web Application", "Mobile App", "Desktop Software", "E-commerce", "ERP/Management System", "API/Backend Service", "Data/AI Project", "Other"];
const priorities = ["Must Have", "Should Have", "Nice to Have"];
const statusStyles = {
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
const emptyForm = () => ({ title: "", projectType: projectTypes[0], description: "", expectedDeadline: "", requirements: [{ title: "", details: "", priority: "Must Have" }] });

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not set" : date.toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

function formatMoney(value, currency) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${currency || "BDT"} ${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "Not available";
}

function RequestSkeleton() {
  return <div aria-label="Loading project requests" className="space-y-3">{[1, 2].map((item) => <Skeleton key={item} className="h-28 rounded-xl" />)}</div>;
}

export default function ProjectRequests() {
  const [requests, setRequests] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionRequestId, setActionRequestId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [decisionMessages, setDecisionMessages] = useState({});
  const [paymentPanelId, setPaymentPanelId] = useState("");
  const [paymentPendingId, setPaymentPendingId] = useState("");
  const [paymentErrors, setPaymentErrors] = useState({});

  const loadRequests = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/client/project-requests", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load project requests.");
      setRequests(result.requests || []);
    } catch (loadError) {
      setError(loadError.message || "Unable to load project requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => loadRequests(true), 0);
    return () => clearTimeout(timer);
  }, [loadRequests]);

  useEffect(() => {
    const paymentState = new URLSearchParams(window.location.search).get("payment");
    const messages = {
      success: "Your payment was confirmed.",
      failed: "Payment was not completed. You can try again while the quote is valid.",
      cancelled: "Payment was cancelled. Your quote is still available.",
      error: "We could not confirm the payment. Check the payment status below or try again.",
    };
    if (!paymentState || !messages[paymentState]) return;
    setNotice(messages[paymentState]);
    window.history.replaceState({}, "", `${window.location.pathname}${window.location.hash}`);
    const timer = setTimeout(() => loadRequests(), 0);
    return () => clearTimeout(timer);
  }, [loadRequests]);

  function updateRequirement(index, field, value) {
    setForm((current) => ({
      ...current,
      requirements: current.requirements.map((requirement, itemIndex) => itemIndex === index ? { ...requirement, [field]: value } : requirement),
    }));
  }

  function startEditing(request) {
    setFormOpen(true);
    setEditingId(request._id);
    setForm({
      title: request.title || "",
      projectType: request.projectType || projectTypes[0],
      description: request.description || "",
      expectedDeadline: request.expectedDeadline ? new Date(request.expectedDeadline).toISOString().slice(0, 10) : "",
      requirements: request.requirements?.length ? request.requirements.map((item) => ({ ...item })) : emptyForm().requirements,
    });
    setNotice("");
  }

  function resetForm() {
    setEditingId("");
    setForm(emptyForm());
    setFormOpen(false);
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!form.requirements.length || form.requirements.some((item) => !item.title.trim() || !item.details.trim())) {
      setError("Add at least one complete requirement with a title and details.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(editingId ? `/api/client/project-requests/${editingId}` : "/api/client/project-requests", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, requirements: form.requirements.map((item) => ({ ...item, title: item.title.trim(), details: item.details.trim() })) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to save your project request.");
      resetForm();
      setNotice(editingId ? "Project request updated." : "Project request submitted.");
      await loadRequests();
    } catch (saveError) {
      setError(saveError.message || "Unable to save your project request.");
    } finally {
      setSaving(false);
    }
  }

  async function cancelRequest(request) {
    if (!window.confirm("Cancel this project request?")) return;
    setError("");
    setNotice("");
    setActionRequestId(request._id);
    try {
      const response = await fetch(`/api/client/project-requests/${request._id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to cancel the request.");
      if (editingId === request._id) resetForm();
      setNotice("Project request cancelled.");
      await loadRequests();
    } catch (cancelError) {
      setError(cancelError.message || "Unable to cancel the request.");
    } finally {
      setActionRequestId("");
    }
  }

  async function submitDecision(request, action) {
    const message = decisionMessages[request._id] || "";
    if (action === "Ask for price change" && !message.trim()) {
      setError("Tell the team what you would like to change.");
      return;
    }
    setError("");
    setNotice("");
    setActionRequestId(request._id);
    try {
      const response = await fetch(`/api/client/project-requests/${request._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, message }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to send your response.");
      setDecisionMessages((current) => ({ ...current, [request._id]: "" }));
      setNotice(result.message || "Your response was sent to the project team.");
      await loadRequests();
    } catch (decisionError) {
      setError(decisionError.message || "Unable to send your response.");
    } finally {
      setActionRequestId("");
    }
  }

  async function startPayment(request) {
    setPaymentPendingId(request._id);
    setPaymentErrors((current) => ({ ...current, [request._id]: "" }));
    try {
      const response = await fetch("/api/payments/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: request._id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to start payment.");
      const gatewayUrl = new URL(result.gatewayUrl);
      if (gatewayUrl.protocol !== "https:" || (gatewayUrl.hostname !== "sslcommerz.com" && !gatewayUrl.hostname.endsWith(".sslcommerz.com"))) {
        throw new Error("SSLCommerz returned an invalid payment page.");
      }
      window.location.assign(gatewayUrl.toString());
    } catch (paymentError) {
      setPaymentErrors((current) => ({ ...current, [request._id]: paymentError.message || "Unable to start payment. Please try again." }));
    } finally {
      setPaymentPendingId("");
    }
  }

  return (
    <SectionRow eyebrow="Start something new" title="My Project Requests" description="Your submissions and the team's replies, all in one place." action={<button type="button" onClick={() => { setEditingId(""); setForm(emptyForm()); setFormOpen(true); setError(""); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#18392c]"><span aria-hidden="true">＋</span>Request a new project</button>}>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => loadRequests(true)} className="font-semibold underline">Retry</button></div>}
      <Toast key={notice} message={notice} onDismiss={() => setNotice("")} />
      {loading ? <RequestSkeleton /> : requests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#cbd6c9] bg-white px-6 py-8 text-center">
          <p className="font-semibold text-[#203a2d]">No requests yet</p>
          <p className="mt-1 text-sm text-[#718074]">When you ask for a project, its progress will show here.</p>
        </div>
      ) : <div className="space-y-3">{requests.map((request) => {
        const editable = ["Submitted", "Needs Clarification"].includes(request.status);
        const quoteVisible = Boolean(request.quote && !request.quoteWithdrawnAt);
        const payments = request.payments || [];
        const hasPendingPayment = payments.some((payment) => payment.status === "Pending");
        const canAskForChange = ["Quote Sent", "Quote Expired", "Quote Declined"].includes(request.status) && !hasPendingPayment;
        const actionPending = actionRequestId === request._id;
        const latestPayment = payments[0];
        const paidPayment = payments.find((payment) => payment.status === "Paid");
        const paymentStateLabel = {
          Pending: "Awaiting payment",
          Paid: "Paid",
          Failed: "Failed",
          Cancelled: "Cancelled",
          "Refund Pending": "Refund pending",
          Refunded: "Refunded",
        };
        return <article key={request._id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#e2e7dd] transition hover:-translate-y-0.5 hover:shadow-md sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-[#203a2d]">{request.title}</h3><p className="mt-1 text-sm text-[#718074]">{request.projectType} · Expected {formatDate(request.expectedDeadline)}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusStyles[request.status] || "bg-slate-100 text-slate-700"}`}>{request.status}</span></div>
          {request.adminResponseMessage && <div className="mt-4 rounded-xl bg-[#f3f5ef] px-4 py-3 text-sm leading-6 text-[#42574a]"><span className="font-semibold">Reply from the team: </span>{request.adminResponseMessage}</div>}
          {request.clientResponseMessage && <div className="mt-3 rounded-xl bg-[#f8faf6] px-4 py-3 text-sm leading-6 text-[#526458]"><span className="font-semibold">Your message: </span>{request.clientResponseMessage}</div>}
          {quoteVisible && <section className="mt-4 rounded-xl border border-violet-200 bg-violet-50/60 p-4">
            <h4 className="font-semibold text-[#354a3c]">{request.status === "Quote Sent" ? "Price quote" : "Earlier price quote"}</h4>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs font-medium text-[#718074]">Estimated price range</dt><dd className="mt-1 font-semibold text-[#354a3c]">{formatMoney(request.quote.minPrice, request.quote.currency)} – {formatMoney(request.quote.maxPrice, request.quote.currency)}</dd></div>
              <div><dt className="text-xs font-medium text-[#718074]">Amount to pay</dt><dd className="mt-1 font-semibold text-[#214b3a]">{formatMoney(request.quote.finalPrice, request.quote.currency)}</dd></div>
              <div><dt className="text-xs font-medium text-[#718074]">Estimated delivery</dt><dd className="mt-1 font-medium text-[#354a3c]">{request.quote.deliveryDays ? `About ${request.quote.deliveryDays} days` : request.quote.expectedEndDate ? `By ${formatDate(request.quote.expectedEndDate)}` : "To be confirmed"}</dd></div>
              <div><dt className="text-xs font-medium text-[#718074]">Valid through</dt><dd className="mt-1 font-medium text-[#354a3c]">{formatDate(request.quote.validityDate)}</dd></div>
            </dl>
            {request.quote.message && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#42574a]"><span className="font-semibold">Message from the team: </span>{request.quote.message}</p>}
            {request.status === "Quote Sent" && <div className="mt-4 space-y-3 border-t border-violet-200 pt-4">
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={paymentPendingId === request._id || actionPending} onClick={() => setPaymentPanelId((current) => current === request._id ? "" : request._id)} className="rounded-lg bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#18392c] active:scale-[.98] disabled:opacity-50">
                  {latestPayment?.status === "Failed" || latestPayment?.status === "Cancelled" ? "Try payment again" : hasPendingPayment ? "Continue payment" : "Accept and pay 100% in advance"}
                </button>
                <button type="button" disabled={actionPending || paymentPendingId === request._id || hasPendingPayment} onClick={() => submitDecision(request, "Decline Quote")} className="rounded-lg border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-800 disabled:opacity-50">{actionPending ? "Sending…" : "Decline quote"}</button>
              </div>
              {!payments.length && <p className="text-xs text-[#718074]">Payment status: Awaiting decision</p>}
              {hasPendingPayment && <p className="text-xs text-[#718074]">A payment session is active. Finish or cancel it before changing your quote decision.</p>}
              <label className="block text-sm font-medium text-[#42574a]">Optional reason for declining<textarea maxLength={2000} value={decisionMessages[request._id] || ""} onChange={(event) => setDecisionMessages((current) => ({ ...current, [request._id]: event.target.value }))} rows={2} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-white px-3 py-2 font-normal" /></label>
              {paymentPanelId === request._id && <div className="rounded-2xl border border-[#cbd6c9] bg-white p-4 sm:p-5" aria-label="Choose how to pay">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#66816d]">Secure checkout</p><h5 className="mt-1 text-lg font-semibold text-[#203a2d]">Choose how to pay</h5></div>
                  <button type="button" aria-label="Close payment options" onClick={() => setPaymentPanelId("")} className="rounded-lg px-2 py-1 text-sm font-semibold text-[#526458] hover:bg-[#f3f5ef]">Close</button>
                </div>
                <div className="mt-4 rounded-xl border-2 border-[#52735c] bg-[#f3f7f1] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h6 className="font-semibold text-[#203a2d]">SSLCommerz</h6><span className="rounded-full bg-[#dcebdd] px-2.5 py-1 text-xs font-bold text-[#31563c]">Recommended</span></div>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-[#718074]">Project</dt><dd className="font-medium text-[#354a3c]">{request.title}</dd></div><div><dt className="text-xs text-[#718074]">Due now</dt><dd className="font-semibold text-[#214b3a]">{formatMoney(request.quote.finalPrice, request.quote.currency)}</dd></div></dl>
                  <p className="mt-2 text-xs text-[#718074]">100% advance payment</p>
                  <button type="button" disabled={paymentPendingId === request._id} onClick={() => startPayment(request)} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#18392c] active:scale-[.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#52735c] disabled:cursor-not-allowed disabled:opacity-60">
                    {paymentPendingId === request._id && <Spinner label="Creating payment session" />}
                    {paymentPendingId === request._id ? "Connecting to SSLCommerz…" : `Pay ${request.quote.currency || "BDT"} ${Number(request.quote.finalPrice).toFixed(2)} with SSLCommerz`}
                  </button>
                  <p className="mt-2 text-center text-xs text-[#718074]">Payments are processed securely by SSLCommerz.</p>
                </div>
                <div className="my-4 flex items-center gap-3 text-xs font-semibold text-[#718074]"><span className="h-px flex-1 bg-[#e2e7dd]" />Other payment options (demo)<span className="h-px flex-1 bg-[#e2e7dd]" /></div>
                <p className="mb-3 text-xs leading-5 text-[#718074]">Demo only. Opens the provider&apos;s website. Use SSLCommerz to complete your payment.</p>
                <div className="flex flex-wrap gap-2">{demoPaymentProviders.map((provider) => <a key={provider.name} href={provider.url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[#d7dfd4] bg-white px-4 py-2.5 text-sm font-semibold text-[#365541] transition hover:-translate-y-0.5 hover:border-[#9aaf9c] hover:shadow-sm active:scale-[.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#52735c]">{provider.name} <span className="text-[10px] font-bold uppercase text-[#849087]">Demo</span></a>)}</div>
                {paymentErrors[request._id] && <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{paymentErrors[request._id]}</div>}
              </div>}
            </div>}
            {canAskForChange && <div className="mt-4 space-y-2 border-t border-violet-200 pt-4">
              <label className="block text-sm font-medium text-[#42574a]">{request.status === "Quote Expired" ? "Ask for a new quote" : "Ask for a price change"}<textarea required maxLength={2000} value={decisionMessages[request._id] || ""} onChange={(event) => setDecisionMessages((current) => ({ ...current, [request._id]: event.target.value }))} rows={2} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-white px-3 py-2 font-normal" placeholder="Tell the team what you would like to change" /></label>
              <button type="button" disabled={actionPending || !(decisionMessages[request._id] || "").trim()} onClick={() => submitDecision(request, "Ask for price change")} className="rounded-lg border border-[#cbd6c9] bg-white px-4 py-2 text-sm font-semibold text-[#365541] disabled:opacity-50">{actionPending ? "Sending…" : request.status === "Quote Expired" ? "Ask for a new quote" : "Ask for a price change"}</button>
            </div>}
          </section>}
          {latestPayment && <div className="mt-4 rounded-xl border border-[#e2e7dd] bg-[#f8faf6] p-4">
            <p className="text-sm font-semibold text-[#354a3c]">Payment status: {paymentStateLabel[latestPayment.status] || latestPayment.status}</p>
            {latestPayment.status === "Refund Pending" && <p className="mt-1 text-sm text-[#526458]">Your refund is being completed by the payment provider.</p>}
            {(latestPayment.status === "Paid" || paidPayment) && <div className="mt-3 border-t border-[#e2e7dd] pt-3">
              <h5 className="font-semibold text-[#203a2d]">Payment receipt</h5>
              <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-[#718074]">Amount</dt><dd className="font-medium text-[#354a3c]">{formatMoney((paidPayment || latestPayment).amount, (paidPayment || latestPayment).currency)}</dd></div>
                <div><dt className="text-xs text-[#718074]">Paid using</dt><dd className="font-medium text-[#354a3c]">{(paidPayment || latestPayment).method || "SSLCommerz"}</dd></div>
                <div><dt className="text-xs text-[#718074]">Date</dt><dd className="font-medium text-[#354a3c]">{formatDate((paidPayment || latestPayment).paidAt || (paidPayment || latestPayment).createdAt)}</dd></div>
                <div><dt className="text-xs text-[#718074]">Reference</dt><dd className="break-all font-medium text-[#354a3c]">{(paidPayment || latestPayment).referenceId}</dd></div>
              </dl>
            </div>}
          </div>}
          {request.convertedProject && <p className="mt-3 text-sm font-semibold text-emerald-800">Your project is now in My Projects.</p>}
          {editable && <div className="mt-3 flex flex-wrap gap-2 border-t border-[#edf0e9] pt-3"><button type="button" disabled={actionPending} onClick={() => startEditing(request)} className="rounded-lg border border-[#cbd6c9] px-3 py-2 text-sm font-semibold text-[#365541] hover:bg-[#f7f7f2] disabled:opacity-50">Edit request</button><button type="button" disabled={actionPending} onClick={() => cancelRequest(request)} className="rounded-lg px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">{actionPending ? "Working…" : "Cancel request"}</button></div>}
        </article>;
      })}</div>}

      {formOpen && <div className="modal-backdrop fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#17281e]/45 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) resetForm(); }}>
        <div role="dialog" aria-modal="true" aria-labelledby="client-request-title" className="modal-panel my-auto max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-[#fbfcf9] p-5 shadow-2xl sm:p-7">
        <form onSubmit={submitRequest} className="space-y-4">
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#66816d]">Project intake</p><h3 id="client-request-title" className="mt-1 text-xl font-semibold text-[#203a2d]">{editingId ? "Update your request" : "Request a new project"}</h3></div><button type="button" aria-label="Close request form" onClick={resetForm} className="grid size-9 place-items-center rounded-lg border border-[#d7dfd4] text-[#526458] hover:bg-white">×</button></div>
          <label className="block text-sm font-medium text-[#42574a]">Project title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal outline-none focus:border-[#66816d] focus:bg-white" /></label>
          <label className="block text-sm font-medium text-[#42574a]">Project type<select value={form.projectType} onChange={(event) => setForm({ ...form, projectType: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 outline-none focus:border-[#66816d] focus:bg-white">{projectTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
          <label className="block text-sm font-medium text-[#42574a]">Description<textarea required maxLength={6000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 font-normal leading-6 outline-none focus:border-[#66816d] focus:bg-white" /></label>
          <label className="block text-sm font-medium text-[#42574a]">Expected deadline<input required type="date" value={form.expectedDeadline} onChange={(event) => setForm({ ...form, expectedDeadline: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2.5 outline-none focus:border-[#66816d] focus:bg-white" /></label>

          <fieldset className="space-y-3 border-t border-[#edf0e9] pt-4">
            <div className="flex items-center justify-between gap-2"><legend className="text-sm font-semibold text-[#42574a]">Requirements <span className="text-rose-600">*</span></legend><button type="button" onClick={() => setForm((current) => ({ ...current, requirements: [...current.requirements, { title: "", details: "", priority: "Must Have" }] }))} className="text-sm font-semibold text-[#52735c] hover:text-[#214b3a]">+ Add item</button></div>
            {form.requirements.map((requirement, index) => (
              <div key={index} className="space-y-2 rounded-xl border border-[#e2e7dd] p-3">
                <div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-wide text-[#849087]">Requirement {index + 1}</span>{form.requirements.length > 1 && <button type="button" aria-label={`Remove requirement ${index + 1}`} onClick={() => setForm((current) => ({ ...current, requirements: current.requirements.filter((_, itemIndex) => itemIndex !== index) }))} className="text-xs font-semibold text-rose-700">Remove</button>}</div>
                <input required maxLength={160} aria-label={`Requirement ${index + 1} title`} value={requirement.title} onChange={(event) => updateRequirement(index, "title", event.target.value)} className="w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d] focus:bg-white" placeholder="Requirement title" />
                <textarea required maxLength={2000} rows={2} aria-label={`Requirement ${index + 1} details`} value={requirement.details} onChange={(event) => updateRequirement(index, "details", event.target.value)} className="w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d] focus:bg-white" placeholder="Details" />
                <select aria-label={`Requirement ${index + 1} priority`} value={requirement.priority} onChange={(event) => updateRequirement(index, "priority", event.target.value)} className="w-full rounded-lg border border-[#d7dfd4] bg-[#fbfcf9] px-3 py-2 text-sm outline-none focus:border-[#66816d] focus:bg-white">{priorities.map((priority) => <option key={priority}>{priority}</option>)}</select>
              </div>
            ))}
          </fieldset>
          <button type="submit" disabled={saving} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#214b3a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#18392c] disabled:cursor-not-allowed disabled:opacity-60">{saving && <Spinner label="Saving request" />}{saving ? "Saving…" : editingId ? "Save changes" : "Submit request"}</button>
        </form>
        </div>
      </div>}
    </SectionRow>
  );
}