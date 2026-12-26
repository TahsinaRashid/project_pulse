const { createHash } = require('node:crypto');
const { getCollection } = require('./db');

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
let collectionPromise;

async function getLoginAttemptsCollection() {
  const collection = await getCollection('loginAttempts');
  if (!collectionPromise) {
    collectionPromise = collection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'login_attempt_expiry' }
    );
  }
  await collectionPromise;
  return collection;
}

function bucketKeys(email, ip) {
  const keys = [];
  if (email) keys.push(`email:${createHash('sha256').update(email).digest('hex')}`);
  if (ip) keys.push(`ip:${createHash('sha256').update(ip).digest('hex')}`);
  return keys;
}

async function isLoginRateLimited(email, ip, now = new Date()) {
  const keys = bucketKeys(email, ip);
  if (!keys.length) return false;
  const collection = await getLoginAttemptsCollection();
  const buckets = await collection.find({
    _id: { $in: keys },
    expiresAt: { $gt: now },
  }).toArray();
  return buckets.some((bucket) => bucket.count >= MAX_FAILED_ATTEMPTS);
}

async function recordFailedLogin(email, ip, now = new Date()) {
  const collection = await getLoginAttemptsCollection();
  const expiresAt = new Date(now.getTime() + WINDOW_MS);
  await Promise.all(bucketKeys(email, ip).map((key) => collection.updateOne(
    { _id: key },
    [{
      $set: {
        count: {
          $cond: [
            { $gt: ['$expiresAt', now] },
            { $add: [{ $ifNull: ['$count', 0] }, 1] },
            1,
          ],
        },
        expiresAt: {
          $cond: [
            { $gt: ['$expiresAt', now] },
            '$expiresAt',
            expiresAt,
          ],
        },
      },
    }],
    { upsert: true }
  )));
}

function getClientIp(req) {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0].trim();
  return forwarded || req.headers.get('x-real-ip')?.trim() || 'unknown';
}

module.exports = {
  isLoginRateLimited,
  recordFailedLogin,
  getClientIp,
};
