const { Schema, model, Types } = require('mongoose');
const { RESPONSE_LEVELS, CONTACT_CHANNELS } = require('../utils/constants');
const { toJSONClean } = require('./common');

// Journal des messages envoyés (preuve de ce qui a été notifié, à qui et quand)
const NotificationLogSchema = new Schema(
  {
    organization: { type: Types.ObjectId, ref: 'Organization', required: true, index: true },
    alert: { type: Types.ObjectId, ref: 'Alert', index: true },
    site: { type: Types.ObjectId, ref: 'Site' },
    contact: { type: Types.ObjectId, ref: 'Contact' },
    level: { type: String, enum: [...RESPONSE_LEVELS, 'test'] },
    channel: { type: String, enum: CONTACT_CHANNELS },
    to: String,
    provider: String,
    status: { type: String, enum: ['sent', 'failed', 'skipped'], required: true },
    error: String,
    providerId: String,
    text: String,
  },
  { timestamps: true }
);

NotificationLogSchema.index({ organization: 1, createdAt: -1 });
NotificationLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 }); // conservé 180 jours

toJSONClean(NotificationLogSchema);
module.exports = model('NotificationLog', NotificationLogSchema);
