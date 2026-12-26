const DELIVERY_STATUS = Object.freeze({
  IN_PROGRESS: 'In Progress',
  SUBMITTED_TO_ADMIN: 'Submitted to Admin',
  CHANGES_REQUESTED: 'Changes Requested',
  HANDED_OVER: 'Handed Over',
  CLIENT_ACCEPTED: 'Client Accepted',
  REVISION_REQUESTED_BY_CLIENT: 'Revision Requested by Client',
});

const LEGACY_HANDED_OVER_STATUS = 'Approved and Handed Over';

function normalizeDeliveryStatus(status) {
  if (status === LEGACY_HANDED_OVER_STATUS) return DELIVERY_STATUS.HANDED_OVER;
  return status || DELIVERY_STATUS.IN_PROGRESS;
}

module.exports = { DELIVERY_STATUS, LEGACY_HANDED_OVER_STATUS, normalizeDeliveryStatus };
