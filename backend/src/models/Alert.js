const { Schema, model, Types } = require('mongoose');
const { toJSONClean } = require('./common');

// Alertes système affichées à la centrale (rondes en retard, scans suspects, SOS…)
const AlertSchema = new Schema(
  {
    organization: { type: Types.ObjectId, ref: 'Organization', required: true, index: true },
    type: {
      type: String,
      enum: [
        'sos',
        'incident',
        'suspicious_scan',
        'patrol_late',
        'patrol_missed',
        'agent_offline',
        'device_change',
        'intrusion',
        'panic',
        'sensor_offline',
        'sensor_tamper',
      ],
      required: true,
    },
    level: { type: String, enum: ['info', 'warning', 'critical'], default: 'warning' },
    title: String,
    message: String,
    site: { type: Types.ObjectId, ref: 'Site' },
    agent: { type: Types.ObjectId, ref: 'User' },
    patrol: { type: Types.ObjectId, ref: 'Patrol' },
    incident: { type: Types.ObjectId, ref: 'Incident' },
    scan: { type: Types.ObjectId, ref: 'ScanEvent' },
    // Capteurs
    sensor: { type: Types.ObjectId, ref: 'Sensor' },
    zone: String,
    occurrences: { type: Number, default: 1 },
    confirmed: { type: Boolean, default: false }, // vrai quand Wi-Fi et caméra concordent
    evidence: [{ type: Types.ObjectId, ref: 'Media' }],
    // Niveaux d'intervention déjà prévenus (date d'envoi) : internal, guarding, police
    dispatch: {
      internal: Date,
      guarding: Date,
      police: Date,
    },
    acknowledged: { type: Boolean, default: false, index: true },
    acknowledgedBy: { type: Types.ObjectId, ref: 'User' },
    acknowledgedAt: Date,
  },
  { timestamps: true }
);

AlertSchema.index({ organization: 1, createdAt: -1 });

toJSONClean(AlertSchema);
module.exports = model('Alert', AlertSchema);
