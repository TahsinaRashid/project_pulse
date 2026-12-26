const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');

function createDeliveryEncryptionError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function resolveDeliveryEncryptionKey(key) {
  if (key === undefined) return getDeliveryEncryptionKey();
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw createDeliveryEncryptionError('KEY_INVALID', 'Delivery encryption key is invalid.');
  }
  return key;
}

function getDeliveryEncryptionKey() {
  const value = process.env.DELIVERY_ENCRYPTION_KEY;
  if (value === undefined || value === '') {
    throw createDeliveryEncryptionError('KEY_MISSING', 'Delivery encryption key is missing.');
  }
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw createDeliveryEncryptionError('KEY_INVALID', 'Delivery encryption key must be exactly 64 hexadecimal characters.');
  }
  return Buffer.from(value, 'hex');
}

function isHexString(value, byteLength) {
  return typeof value === 'string'
    && value.length > 0
    && value.length % 2 === 0
    && /^[a-fA-F0-9]+$/.test(value)
    && (!byteLength || value.length === byteLength * 2);
}

function readEncryptedRecord(encrypted) {
  if (!encrypted || typeof encrypted !== 'object' || Array.isArray(encrypted)) {
    throw createDeliveryEncryptionError('RECORD_INCOMPLETE', 'Encrypted delivery credential is incomplete.');
  }

  // The original stored format is hex { iv, authTag, ciphertext }. Accept
  // tag/data aliases for records written by early versions of the flow.
  const iv = encrypted.iv;
  const authTag = encrypted.authTag || encrypted.tag;
  const ciphertext = encrypted.ciphertext || encrypted.data;
  if (!isHexString(iv, 12) || !isHexString(authTag, 16) || !isHexString(ciphertext)) {
    throw createDeliveryEncryptionError('RECORD_INCOMPLETE', 'Encrypted delivery credential is incomplete or has an unsupported format.');
  }
  return { iv, authTag, ciphertext };
}

function encryptDeliverySecret(value, key) {
  const encryptionKey = resolveDeliveryEncryptionKey(key);
  if (typeof value !== 'string' || value.length === 0) {
    throw createDeliveryEncryptionError('RECORD_INCOMPLETE', 'Delivery credential must be a non-empty string.');
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const encrypted = {
    ciphertext: ciphertext.toString('hex'),
    iv: iv.toString('hex'),
    authTag: cipher.getAuthTag().toString('hex'),
  };
  readEncryptedRecord(encrypted);
  return encrypted;
}

function decryptDeliverySecret(encrypted, key) {
  const encryptionKey = resolveDeliveryEncryptionKey(key);
  const record = readEncryptedRecord(encrypted);
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(record.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(record.authTag, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  } catch (cause) {
    const error = createDeliveryEncryptionError('DECRYPT_FAILED', 'Delivery credential could not be decrypted.');
    error.cause = cause;
    throw error;
  }
}

module.exports = {
  getDeliveryEncryptionKey,
  encryptDeliverySecret,
  decryptDeliverySecret,
};
