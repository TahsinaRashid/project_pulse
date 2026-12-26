const { makeModel } = require('../lib/mongoModel');
const { getCollection, ObjectId, normalizeObjectId } = require('../lib/db');

const paymentStatuses = ['Pending', 'Paid', 'Failed', 'Cancelled', 'Refund Pending', 'Refunded'];

const model = makeModel('payments');
let indexPromise;

async function ensureIndexes() {
  if (!indexPromise) {
    indexPromise = getCollection('payments')
      .then(async (collection) => {
        await Promise.all([
          collection.createIndex({ tranId: 1 }, { unique: true, name: 'unique_payment_tran_id' }),
          collection.createIndex(
            { request: 1, status: 1 },
            {
              unique: true,
              name: 'one_pending_payment_per_request',
              partialFilterExpression: { status: 'Pending' },
            }
          ),
          collection.createIndex(
            { request: 1, status: 1 },
            {
              unique: true,
              name: 'one_paid_payment_per_request',
              partialFilterExpression: { status: 'Paid' },
            }
          ),
        ]);
      })
      .catch((error) => {
        indexPromise = null;
        throw error;
      });
  }
  return indexPromise;
}

const createDocument = model.create.bind(model);
model.create = async (data) => {
  if (!data || typeof data.tranId !== 'string' || !data.tranId.trim()) {
    throw new Error('Payment transaction ID is required.');
  }
  if (!data.request) throw new Error('Payment request is required.');
  if (!data.client) throw new Error('Payment client is required.');
  if (!Number.isFinite(Number(data.amount)) || Number(data.amount) <= 0) throw new Error('Payment amount must be greater than zero.');
  if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) throw new Error('Payment currency must be a three-letter code.');
  if (!paymentStatuses.includes(data.status || 'Pending')) {
    throw new Error('Invalid payment status.');
  }
  if ((data.status || 'Pending') !== 'Pending') {
    throw new Error('New payment attempts must start as Pending.');
  }
  if (data.method != null && (typeof data.method !== 'string' || !data.method.trim())) {
    throw new Error('Payment method must be a non-empty string when provided.');
  }
  const request = data.request ? normalizeObjectId(data.request) : null;
  const project = data.project ? normalizeObjectId(data.project) : null;
  const client = normalizeObjectId(data.client);
  if (!(request instanceof ObjectId) || (project && !(project instanceof ObjectId)) || !(client instanceof ObjectId)) {
    throw new Error('Payment references must be valid MongoDB IDs.');
  }
  await ensureIndexes();
  const now = new Date();
  return createDocument({
    request,
    project,
    client,
    amount: Number(data.amount),
    currency: data.currency,
    method: data.method ? data.method.trim() : null,
    status: data.status || 'Pending',
    tranId: data.tranId.trim(),
    gatewayPageUrl: data.gatewayPageUrl || null,
    sessionKey: data.sessionKey || null,
    quoteSentAt: data.quoteSentAt || null,
    valId: data.valId || null,
    bankTranId: data.bankTranId || null,
    refundTranId: data.refundTranId || null,
    paidAt: data.paidAt || null,
    refundedAt: data.refundedAt || null,
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now,
  });
};

model.ensureIndexes = ensureIndexes;
model.statuses = paymentStatuses;

module.exports = model;
