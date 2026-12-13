const { Schema, model, Types } = require('mongoose');
const { SENSOR_EVENT_TYPES } = require('../utils/constants');
const { toJSONClean } = require('./common');

const SensorEventSchema = new Schema(
  {
    organization: { type: Types.ObjectId, ref: 'Organization', required: true, index: true },
    site: { type: Types.ObjectId, ref: 'Site', required: true, index: true },
    sensor: { type: Types.ObjectId, ref: 'Sensor', required: true, index: true },
    kind: String, // type du capteur au moment de l'événement
    type: { type: String, enum: SENSOR_EVENT_TYPES, required: true },
    zone: String,
    confidence: { type: Number, min: 0, max: 1 },
    at: { type: Date, required: true }, // heure de l'événement (capteur)
    receivedAt: { type: Date, default: Date.now },
    expected: { type: Boolean, default: false }, // présence attendue (agent en ronde, horaires d'ouverture)
    alert: { type: Types.ObjectId, ref: 'Alert' },
    data: Schema.Types.Mixed,
  },
  { timestamps: false }
);

SensorEventSchema.index({ site: 1, at: -1 });
// Les événements bruts sont purgés au bout de 90 jours (les alertes restent)
SensorEventSchema.index({ receivedAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

toJSONClean(SensorEventSchema);
module.exports = model('SensorEvent', SensorEventSchema);
