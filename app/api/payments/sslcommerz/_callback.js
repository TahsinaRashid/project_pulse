const { NextResponse } = require('next/server');
const Payment = require('../../../../models/Payment');
const { getAppUrl } = require('../../../../lib/sslcommerz');
const { processValidatedCallback } = require('../../../../lib/paymentProcessing');

function callbackValue(formData, name, maxLength) {
  const value = formData.get(name);
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength + 1);
}

async function readCallback(req) {
  const formData = await req.formData();
  return {
    tranId: callbackValue(formData, 'tran_id', 30),
    valId: callbackValue(formData, 'val_id', 50),
  };
}

function redirectToClient(paymentState) {
  const url = new URL(`${getAppUrl()}/dashboard/client`);
  url.searchParams.set('payment', paymentState);
  return NextResponse.redirect(url, 303);
}

async function markAttempt(tranId, status) {
  if (!tranId || tranId.length > 30) return;
  await Payment.updateOne(
    { tranId, status: 'Pending' },
    { $set: { status, updatedAt: new Date() } }
  );
}

async function getPaymentStatus(tranId) {
  if (!tranId || tranId.length > 30) return null;
  const payment = await Payment.findOne({ tranId }).select('status').lean();
  return payment?.status || null;
}

module.exports = { readCallback, redirectToClient, markAttempt, getPaymentStatus, processValidatedCallback };
