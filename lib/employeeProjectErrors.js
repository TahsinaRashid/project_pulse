function safeErrorMessage(error, sensitiveValues = []) {
  let message = String(error?.message || error || 'Unknown server error');
  for (const value of sensitiveValues) {
    if (value) message = message.split(String(value)).join('[REDACTED]');
  }
  const encryptionKey = process.env.DELIVERY_ENCRYPTION_KEY;
  if (encryptionKey) message = message.split(encryptionKey).join('[REDACTED]');
  return message
    .replace(/(mongodb(?:\+srv)?:\/\/)[^\s/@]+@/gi, '$1[REDACTED]@')
    .replace(/(password|passwd|secret|encryption[_ -]?key)\s*[=:]\s*[^,\s]+/gi, '$1=[REDACTED]');
}

function logEmployeeProjectError(code, error, sensitiveValues) {
  if (process.env.NODE_ENV === 'development') {
    console.error(`[${code}] ${safeErrorMessage(error, sensitiveValues)}`);
  }
}

module.exports = { logEmployeeProjectError };
