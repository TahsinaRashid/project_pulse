const { readCallback, redirectToClient, processValidatedCallback } = require('../_callback');

export async function POST(req) {
  try {
    const { tranId, valId } = await readCallback(req);
    const paid = await processValidatedCallback(tranId, valId);
    return redirectToClient(paid ? 'success' : 'failed');
  } catch {
    try {
      return redirectToClient('error');
    } catch {
      return new Response('Payment confirmation could not be completed.', { status: 500 });
    }
  }
}
