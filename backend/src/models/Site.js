const { Schema, model, Types } = require('mongoose');
const { PointSchema, toJSONClean } = require('./common');
const { MODULES } = require('../utils/constants');

const SiteSchema = new Schema(
  {
    organization: { type: Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, trim: true, uppercase: true },
    client: { type: String, trim: true }, // client final protégé (si société de gardiennage)
    address: String,
    city: { type: String, default: 'Kinshasa' },
    location: PointSchema,
    // Zone autorisée du site (géofence) — rayon simple autour du centre
    geofenceRadius: { type: Number, default: 300 },
    contactName: String,
    contactPhone: String,
    instructions: String, // consignes générales du poste
    active: { type: Boolean, default: true },
    // Modules actifs sur ce site (sous-ensemble de ceux du client). Absent = tous ceux du client.
    modules: { type: [String], enum: MODULES, default: undefined },
    // Sécurité par capteurs
    security: {
      // armed = toujours surveillé ; disarmed = alertes coupées ; auto = surveillé hors des horaires d'ouverture
      mode: { type: String, enum: ['auto', 'armed', 'disarmed'], default: 'auto' },
      // Horaires où la présence est normale. days : 0 = dimanche ... 6 = samedi ; from/to : 'HH:MM'
      openHours: {
        type: [{ _id: false, days: [Number], from: String, to: String }],
        default: [],
      },
      cooldownSeconds: { type: Number, default: 120 },
      confirmWindowSeconds: { type: Number, default: 90 },
      // Notifications et escalade (délais en minutes, comptés depuis le début de l'alerte non prise en charge)
      intervention: {
        guardingDelayMin: { type: Number, default: 5 },
        policeDelayMin: { type: Number, default: 15 },
        // La police n'est prévenue que si une convention écrite existe : jamais d'envoi automatique sans elle
        policeAgreement: { type: Boolean, default: false },
        policeAgreementRef: { type: String, trim: true },
        // Alertes « à vérifier » (Wi-Fi seul) : prévenir aussi l'équipe interne
        notifyWarnings: { type: Boolean, default: true },
      },
    },
  },
  { timestamps: true }
);

SiteSchema.index({ location: '2dsphere' }, { sparse: true });
SiteSchema.index({ organization: 1, code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });

toJSONClean(SiteSchema);
module.exports = model('Site', SiteSchema);
