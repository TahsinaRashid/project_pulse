const { connect, ObjectId } = require('../../../../lib/db');
const { requireUser, jsonResponse } = require('../../../../lib/auth');
const ProjectRequest = require('../../../../models/ProjectRequest');
const Payment = require('../../../../models/Payment');
const { expireQuoteIfNeeded, getPaymentCurrency } = require('../../../../lib/projectRequests');
const { getSslcommerzConfig, getPaymentCallbackUrls, createTransactionId, amountToCents, formatAmount } = require('../../../../lib/sslcommerz');
const { z } = require('zod');

const startSchema = z.object({
  requestId: z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid project request ID.'),
}).strict();

function profileValue(user, keys, fallback, maxLength) {
  for (const key of keys) {
    const value = typeof user[key] === 'string' ? user[key].trim() : '';
    if (value) return value.slice(0, maxLength);
  }
  return fallback;
}

function isTrustedGatewayUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && (url.hostname === 'sslcommerz.com' || url.hostname.endsWith('.sslcommerz.com'));
  } catch {
    return false;
  }
}

export async function POST(req) {
  try {
    const { user, response } = await requireUser(req, ['CLIENT', 'Client']);
    if (response) return response;
    let body;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ message: 'Provide a valid project request ID.' }, 400);
    }
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ message: parsed.error.issues[0]?.message || 'Invalid project request ID.' }, 400);
    const { requestId } = parsed.data;
    if (!ObjectId.isValid(requestId)) return jsonResponse({ message: 'Invalid project request ID.' }, 400);

    await connect();
    let request = await ProjectRequest.findById(requestId).lean();
    if (!request) return jsonResponse({ message: 'Project request not found.' }, 404);
    if (request.client?.toString() !== user._id.toString()) return jsonResponse({ message: 'Forbidden' }, 403);
    request = await expireQuoteIfNeeded(request);
    if (request.status !== 'Quote Sent' || !request.quote) {
      return jsonResponse({ message: 'This quote is not available for payment.' }, 409);
    }

    const currency = String(request.quote.currency || getPaymentCurrency()).trim().toUpperCase();
    const amountCents = amountToCents(request.quote.finalPrice);
    if (!/^[A-Z]{3}$/.test(currency) || amountCents === null) {
      return jsonResponse({ message: 'The saved quote does not have a valid payment amount or currency.' }, 409);
    }
    if (amountCents < 1000 || amountCents > 50000000) {
      return jsonResponse({ message: `SSLCommerz accepts payments from ${currency} 10.00 to ${currency} 500,000.00.` }, 400);
    }

    const activePayment = await Payment.findOne({ request: request._id, client: user._id, status: 'Pending' }).lean();
    if (activePayment) {
      if (activePayment.gatewayPageUrl && isTrustedGatewayUrl(activePayment.gatewayPageUrl)) {
        return jsonResponse({ gatewayUrl: activePayment.gatewayPageUrl }, 200, { 'Cache-Control': 'no-store' });
      }
      return jsonResponse({ message: 'A payment session is already being prepared. Please wait a moment and try again.' }, 409);
    }

    const config = getSslcommerzConfig();
    const callbacks = getPaymentCallbackUrls();
    const tranId = createTransactionId();
    const payment = await Payment.create({
      request: request._id,
      client: user._id,
      amount: Number(formatAmount(amountCents)),
      currency,
      status: 'Pending',
      tranId,
      quoteSentAt: request.quote.sentAt || null,
    });

    const form = new URLSearchParams({
      store_id: config.storeId,
      store_passwd: config.storePassword,
      total_amount: formatAmount(amountCents),
      currency,
      tran_id: tranId,
      success_url: callbacks.successUrl,
      fail_url: callbacks.failUrl,
      cancel_url: callbacks.cancelUrl,
      ipn_url: callbacks.ipnUrl,
      cus_name: profileValue(user, ['name'], 'Project Pulse Client', 50),
      cus_email: typeof user.email === 'string' && user.email.length <= 50 ? user.email : 'customer@example.com',
      cus_add1: profileValue(user, ['address', 'addressLine1'], 'Address not provided', 50),
      cus_city: profileValue(user, ['city'], 'Dhaka', 50),
      cus_postcode: profileValue(user, ['postcode', 'postalCode'], '1000', 30),
      cus_country: profileValue(user, ['country'], 'Bangladesh', 50),
      cus_phone: profileValue(user, ['phone', 'phoneNumber'], '01700000000', 20),
      product_name: String(request.title || 'Project request').slice(0, 255),
      product_category: String(request.projectType || 'Software service').slice(0, 100),
      product_profile: 'general',
      shipping_method: 'NO',
      num_of_item: '1',
      value_a: request._id.toString(),
    });

    let session;
    try {
      const gatewayResponse = await fetch(config.sessionUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
      if (!gatewayResponse.ok) throw new Error('SSLCommerz rejected the payment session.');
      session = await gatewayResponse.json();
    } catch {
      await Payment.updateOne(
        { _id: payment._id, status: 'Pending' },
        { $set: { status: 'Failed', updatedAt: new Date() } }
      );
      return jsonResponse({ message: 'SSLCommerz could not start this payment. Please try again.' }, 502);
    }

    if (String(session?.status || '').toUpperCase() !== 'SUCCESS' || !isTrustedGatewayUrl(session?.GatewayPageURL)) {
      await Payment.updateOne(
        { _id: payment._id, status: 'Pending' },
        { $set: { status: 'Failed', updatedAt: new Date() } }
      );
      return jsonResponse({ message: 'SSLCommerz could not start this payment. Please try again.' }, 502);
    }

    await Payment.updateOne(
      { _id: payment._id, status: 'Pending' },
      {
        $set: {
          gatewayPageUrl: session.GatewayPageURL,
          sessionKey: typeof session.sessionkey === 'string' ? session.sessionkey.slice(0, 50) : null,
          updatedAt: new Date(),
        },
      }
    );
    return jsonResponse({ gatewayUrl: session.GatewayPageURL }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    if (error?.code === 11000) {
      return jsonResponse({ message: 'A payment session is already active. Complete or cancel it before starting another.' }, 409);
    }
    if (error?.message === 'SSLCZ_STORE_ID and SSLCZ_STORE_PASSWORD must be configured.') {
      return jsonResponse({ message: 'SSLCommerz credentials are not configured on the server.' }, 500);
    }
    if (error?.message === 'NEXT_PUBLIC_APP_URL must be configured.') {
      return jsonResponse({ message: 'Set NEXT_PUBLIC_APP_URL before enabling payments.' }, 500);
    }
    return jsonResponse({ message: 'Unable to start the payment right now. Please try again.' }, 500);
  }
}
