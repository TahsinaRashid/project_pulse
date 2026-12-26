const Payment = require('../models/Payment');
const ProjectRequest = require('../models/ProjectRequest');
const Activity = require('../models/Activity');
const { getSslcommerzConfig, amountToCents, createTransactionId } = require('./sslcommerz');

async function validateTransaction(valId) {
  const config = getSslcommerzConfig();
  const url = new URL(config.validationUrl);
  url.search = new URLSearchParams({
    val_id: valId,
    store_id: config.storeId,
    store_passwd: config.storePassword,
    format: 'json',
  }).toString();

  const response = await fetch(url, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('SSLCommerz validation service is unavailable.');
  const result = await response.json();
  if (!result || typeof result !== 'object') throw new Error('SSLCommerz returned an invalid validation response.');
  return result;
}

async function markPaymentFailed(tranId) {
  if (!tranId) return;
  await Payment.updateOne(
    { tranId, status: 'Pending' },
    { $set: { status: 'Failed', updatedAt: new Date() } }
  );
}

async function applyValidatedPayment(payment, validation, submittedValId) {
  const status = String(validation.status || '').toUpperCase();
  const amountValue = validation.currency_amount || validation.amount;
  const validatedAmount = amountToCents(amountValue);
  const paymentAmount = amountToCents(payment.amount);
  const method = String(validation.card_type || validation.card_brand || '').trim().slice(0, 80);
  const isMatchingTransaction = validation.tran_id === payment.tranId
    && validation.val_id === submittedValId
    && validatedAmount !== null
    && validatedAmount === paymentAmount
    && String(validation.currency_type || validation.currency || '').trim().toUpperCase() === payment.currency
    && method.length > 0;

  if (!['VALID', 'VALIDATED'].includes(status) || !isMatchingTransaction) {
    await markPaymentFailed(payment.tranId);
    return false;
  }
  if (payment.status === 'Paid') return true;
  if (payment.status !== 'Pending') return false;

  const request = await ProjectRequest.findById(payment.request).lean();
  if (!request) {
    await markPaymentFailed(payment.tranId);
    return false;
  }

  const paymentId = payment._id.toString();
  const matchingQuote = request.quote?.sentAt
    && payment.quoteSentAt
    && new Date(request.quote.sentAt).getTime() === new Date(payment.quoteSentAt).getTime()
    && amountToCents(request.quote.finalPrice) === paymentAmount
    && String(request.quote.currency || '').trim().toUpperCase() === payment.currency;
  const alreadyReserved = request.status === 'Paid and Ready to Start'
    && request.paidPaymentId?.toString() === paymentId;

  if (!alreadyReserved) {
    if (!matchingQuote || !['Quote Sent', 'Quote Expired'].includes(request.status)) {
      await markPaymentFailed(payment.tranId);
      return false;
    }

    const reservation = await ProjectRequest.updateOne(
      {
        _id: request._id,
        status: { $in: ['Quote Sent', 'Quote Expired'] },
        'quote.sentAt': payment.quoteSentAt,
        paidPaymentId: { $exists: false },
      },
      {
        $set: {
          status: 'Paid and Ready to Start',
          paidPaymentId: payment._id,
          paidAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    if (!reservation.matchedCount) {
      const currentRequest = await ProjectRequest.findById(payment.request).lean();
      if (currentRequest?.status !== 'Paid and Ready to Start' || currentRequest.paidPaymentId?.toString() !== paymentId) {
        await markPaymentFailed(payment.tranId);
        return false;
      }
    } else {
      await Activity.create({
        projectRequestId: request._id,
        actorId: payment.client,
        type: 'PROJECT_REQUEST_PAYMENT_CONFIRMED',
        visibility: 'ADMIN',
        description: 'The client payment was validated by SSLCommerz.',
        createdAt: new Date(),
      });
    }
  }

  const paidAt = validation.tran_date && !Number.isNaN(new Date(validation.tran_date).getTime())
    ? new Date(validation.tran_date)
    : new Date();
  const updated = await Payment.updateOne(
    { _id: payment._id, status: 'Pending' },
    {
      $set: {
        status: 'Paid',
        method,
        valId: submittedValId,
        bankTranId: typeof validation.bank_tran_id === 'string' ? validation.bank_tran_id.slice(0, 80) : null,
        paidAt,
        updatedAt: new Date(),
      },
    }
  );
  if (!updated.matchedCount) {
    const currentPayment = await Payment.findById(payment._id).lean();
    return currentPayment?.status === 'Paid';
  }
  return true;
}

async function processValidatedCallback(tranId, valId) {
  if (!tranId || !valId || tranId.length > 30 || valId.length > 50) return false;
  const payment = await Payment.findOne({ tranId }).lean();
  if (!payment) return false;
  if (payment.status === 'Paid') return true;
  if (payment.status !== 'Pending') return false;
  const validation = await validateTransaction(valId);
  return applyValidatedPayment(payment, validation, valId);
}

function createRefundTransactionId() {
  return createTransactionId('PR');
}

async function submitGatewayRefund(payment) {
  if (!payment.bankTranId || !payment.refundTranId) return false;
  try {
    const config = getSslcommerzConfig();
    const url = new URL(config.refundUrl);
    url.search = new URLSearchParams({
      bank_tran_id: payment.bankTranId,
      refund_trans_id: payment.refundTranId,
      refund_amount: Number(payment.amount).toFixed(2),
      refund_remarks: 'Project request cancelled by administrator',
      refe_id: payment.tranId,
      store_id: config.storeId,
      store_passwd: config.storePassword,
      format: 'json',
    }).toString();

    const response = await fetch(url, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) return false;
    const result = await response.json();
    if (String(result?.APIConnect || '').toUpperCase() !== 'DONE' || !result.refund_ref_id) return false;
    if (String(result.status || '').toLowerCase() === 'failed') return false;

    const statusUrl = new URL(config.refundUrl);
    statusUrl.search = new URLSearchParams({
      refund_ref_id: result.refund_ref_id,
      store_id: config.storeId,
      store_passwd: config.storePassword,
      format: 'json',
    }).toString();
    const statusResponse = await fetch(statusUrl, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!statusResponse.ok) return false;
    const refundStatus = await statusResponse.json();
    return String(refundStatus?.status || '').toLowerCase() === 'refunded';
  } catch {
    return false;
  }
}

module.exports = {
  validateTransaction,
  markPaymentFailed,
  processValidatedCallback,
  createRefundTransactionId,
  submitGatewayRefund,
};
