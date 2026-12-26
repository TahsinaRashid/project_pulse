const { readCallback, redirectToClient, markAttempt, getPaymentStatus } = require('../_callback');

export async function POST(req) {
  try {
    const { tranId } = await readCallback(req);
    await markAttempt(tranId, 'Cancelled');
    return redirectToClient(await getPaymentStatus(tranId) === 'Paid' ? 'success' : 'cancelled');
  } catch {
    try {
      return redirectToClient('error');
    } catch {
      return new Response('Payment status could not be updated.', { status: 500 });
    }
  }
}
