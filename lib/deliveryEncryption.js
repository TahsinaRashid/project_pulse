const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');

function getDeliveryEncryptionKey() {
  const value = process.env.DELIVERY_ENCRYPTION_KEY;
  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    const error = new Error('DELIVERY_ENCRYPTION_KEY must be exactly 64 hexadecimal characters.');
    error.code = 'DELIVERY_ENCRYPTION_KEY_INVALID';
    throw error;
  }
  return Buffer.from(value, 'hex');
}

function encryptDeliverySecret(value, key = getDeliveryEncryptionKey()) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('hex'),
    iv: iv.toString('hex'),
    authTag: cipher.getAuthTag().toString('hex'),
  };
}

function decryptDeliverySecret(encrypted, key = getDeliveryEncryptionKey()) {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(encrypted.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

module.exports = { getDeliveryEncryptionKey, encryptDeliverySecret, decryptDeliverySecret };
