const { randomBytes } = require('node:crypto');

function isLiveEnvironment() {
  return ['true', '1'].includes(String(process.env.SSLCZ_IS_LIVE || '').trim().toLowerCase());
}

function getSslcommerzConfig() {
  const storeId = String(process.env.SSLCZ_STORE_ID || '').trim();
  const storePassword = String(process.env.SSLCZ_STORE_PASSWORD || '').trim();
  if (!storeId || !storePassword) {
    throw new Error('SSLCZ_STORE_ID and SSLCZ_STORE_PASSWORD must be configured.');
  }

  const host = isLiveEnvironment() ? 'https://securepay.sslcommerz.com' : 'https://sandbox.sslcommerz.com';
  const sessionUrl = process.env.SSLCZ_SESSION_API_URL?.trim() || `${host}/gwprocess/v4/api.php`;
  const validationUrl = process.env.SSLCZ_VALIDATION_API_URL?.trim() || `${host}/validator/api/validationserverAPI.php`;
  const refundUrl = `${new URL(validationUrl).origin}/validator/api/merchantTransIDvalidationAPI.php`;

  for (const endpoint of [sessionUrl, validationUrl, refundUrl]) {
    if (new URL(endpoint).protocol !== 'https:') {
      throw new Error('SSLCommerz API URLs must use HTTPS.');
    }
  }

  return { storeId, storePassword, sessionUrl, validationUrl, refundUrl };
}

function getAppUrl() {
  const configuredUrl = String(process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (!configuredUrl) throw new Error('NEXT_PUBLIC_APP_URL must be configured.');
  const parsed = new URL(configuredUrl);
  const isLocalHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('NEXT_PUBLIC_APP_URL must use HTTPS except for localhost.');
  }
  if (parsed.search || parsed.hash) throw new Error('NEXT_PUBLIC_APP_URL cannot include a query or fragment.');
  return configuredUrl;
}

function getPaymentCallbackUrls() {
  const baseUrl = getAppUrl();
  return {
    successUrl: `${baseUrl}/api/payments/sslcommerz/success`,
    failUrl: `${baseUrl}/api/payments/sslcommerz/fail`,
    cancelUrl: `${baseUrl}/api/payments/sslcommerz/cancel`,
    ipnUrl: `${baseUrl}/api/payments/sslcommerz/ipn`,
  };
}

function createTransactionId(prefix = 'PP') {
  return `${prefix}${randomBytes(14).toString('hex')}`;
}

function amountToCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents)) return null;
  if (Math.abs(amount * 100 - cents) > 0.000001) return null;
  return cents;
}

function formatAmount(cents) {
  return (cents / 100).toFixed(2);
}

module.exports = {
  isLiveEnvironment,
  getSslcommerzConfig,
  getAppUrl,
  getPaymentCallbackUrls,
  createTransactionId,
  amountToCents,
  formatAmount,
};
