const ProjectRequest = require('../models/ProjectRequest');
const Activity = require('../models/Activity');

function getPaymentCurrency() {
  return (process.env.PAYMENT_CURRENCY || 'BDT').trim().toUpperCase();
}

function getQuoteValidityEnd(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCHours(23, 59, 59, 999);
  return date;
}

function publicProjectRequest(request) {
  const visibleRequest = { ...request };
  delete visibleRequest.adminNotes;
  delete visibleRequest.budgetRange;
  delete visibleRequest.adminHistory;
  if (visibleRequest.quote) {
    visibleRequest.quote = { ...visibleRequest.quote };
    delete visibleRequest.quote.sentBy;
  }
  return visibleRequest;
}

async function expireQuoteIfNeeded(request, now = new Date()) {
  if (request.status !== 'Quote Sent' || !request.quote?.validityDate) return request;
  const expiry = new Date(request.quote.validityDate);
  if (Number.isNaN(expiry.getTime())) return request;
  expiry.setUTCHours(23, 59, 59, 999);
  if (now.getTime() <= expiry.getTime()) return request;

  const updatedAt = new Date(now);
  const result = await ProjectRequest.updateOne(
    { _id: request._id, status: 'Quote Sent' },
    { $set: { status: 'Quote Expired', quoteExpiredAt: updatedAt, updatedAt } }
  );
  if (result.modifiedCount) {
    await Activity.create({
      projectRequestId: request._id,
      type: 'PROJECT_REQUEST_QUOTE_EXPIRED',
      visibility: 'ADMIN',
      description: 'The quote expired.',
      createdAt: updatedAt,
    });
  }
  return { ...request, status: 'Quote Expired', quoteExpiredAt: updatedAt, updatedAt };
}

async function expireQuotesIfNeeded(requests, now = new Date()) {
  return Promise.all(requests.map((request) => expireQuoteIfNeeded(request, now)));
}

module.exports = { getPaymentCurrency, getQuoteValidityEnd, publicProjectRequest, expireQuoteIfNeeded, expireQuotesIfNeeded };
