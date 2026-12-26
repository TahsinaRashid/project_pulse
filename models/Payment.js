const { makeModel } = require('../lib/mongoModel');
const { getCollection, ObjectId, normalizeObjectId } = require('../lib/db');

const paymentStatuses = ['Pending', 'Paid', 'Failed', 'Cancelled', 'Refund Pending', 'Refunded'];

const model = makeModel('payments');
let indexPromise;

async function ensureIndexes() {
  if (!indexPromise) {
    indexPromise = getCollection('payments')
      .then((collection) => collection.createIndex({ tranId: 1 }, { unique: true, name: 'unique_payment_tran_id' }))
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
  if (!data.client) throw new Error('Payment client is required.');
  if (!Number.isFinite(Number(data.amount)) || Number(data.amount) <= 0) throw new Error('Payment amount must be greater than zero.');
  if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) throw new Error('Payment currency must be a three-letter code.');
  if (typeof data.method !== 'string' || !data.method.trim()) throw new Error('Payment method is required.');
  if (!paymentStatuses.includes(data.status || 'Pending')) {
    throw new Error('Invalid payment status.');
  }
  const request = data.request ? normalizeObjectId(data.request) : null;
  const project = data.project ? normalizeObjectId(data.project) : null;
  const client = normalizeObjectId(data.client);
  if ((request && !(request instanceof ObjectId)) || (project && !(project instanceof ObjectId)) || !(client instanceof ObjectId)) {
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
    method: data.method.trim(),
    status: data.status || 'Pending',
    tranId: data.tranId.trim(),
    valId: data.valId || null,
    bankTranId: data.bankTranId || null,
    paidAt: data.paidAt || null,
    refundedAt: data.refundedAt || null,
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now,
  });
};

model.ensureIndexes = ensureIndexes;
model.statuses = paymentStatuses;

module.exports = model;
