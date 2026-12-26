const { readCallback, markAttempt, processValidatedCallback } = require('../_callback');

export async function POST(req) {
  try {
    const { tranId, valId } = await readCallback(req);
    if (!tranId || !valId || tranId.length > 30 || valId.length > 50) return new Response('OK', { status: 200 });
    const paid = await processValidatedCallback(tranId, valId);
    if (!paid) await markAttempt(tranId, 'Failed');
    return new Response('OK', { status: 200 });
  } catch {
    return new Response('Notification could not be validated.', { status: 503 });
  }
}
