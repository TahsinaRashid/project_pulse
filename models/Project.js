const { makeModel } = require('../lib/mongoModel');
const { DELIVERY_STATUS, LEGACY_HANDED_OVER_STATUS, normalizeDeliveryStatus } = require('../lib/deliveryStatus');

const Project = makeModel('projects');
Project.DELIVERY_STATUS = DELIVERY_STATUS;
Project.LEGACY_HANDED_OVER_STATUS = LEGACY_HANDED_OVER_STATUS;
Project.normalizeDeliveryStatus = normalizeDeliveryStatus;

module.exports = Project;
