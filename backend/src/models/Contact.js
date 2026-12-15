const { Schema, model, Types } = require('mongoose');
const { RESPONSE_LEVELS, CONTACT_CHANNELS } = require('../utils/constants');
const { toJSONClean } = require('./common');

// Personne ou service à prévenir quand une alerte de sécurité survient (équipe interne, gardiennage, police)
const ContactSchema = new Schema(
  {
    organization: { type: Types.ObjectId, ref: 'Organization', required: true, index: true },
    site: { type: Types.ObjectId, ref: 'Site' }, // absent = tous les sites de la société
    name: { type: String, required: true, trim: true },
    organizationName: { type: String, trim: true }, // ex. société de gardiennage, commissariat
    level: { type: String, enum: RESPONSE_LEVELS, required: true, index: true },
    phone: { type: String, required: true, trim: true }, // format international +243...
    channels: { type: [String], enum: CONTACT_CHANNELS, default: ['sms'] },
    active: { type: Boolean, default: true },
    notes: String,
  },
  { timestamps: true }
);

toJSONClean(ContactSchema);
module.exports = model('Contact', ContactSchema);
