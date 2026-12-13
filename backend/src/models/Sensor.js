const { Schema, model, Types } = require('mongoose');
const { SENSOR_KINDS } = require('../utils/constants');
const { toJSONClean } = require('./common');

// Capteur ou caméra rattaché à un site. Il s'authentifie par une clé propre (HMAC), jamais par un JWT utilisateur.
const SensorSchema = new Schema(
  {
    organization: { type: Types.ObjectId, ref: 'Organization', required: true, index: true },
    site: { type: Types.ObjectId, ref: 'Site', required: true, index: true },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: SENSOR_KINDS, required: true },
    zone: { type: String, trim: true }, // ex. Réserve, Caisse, Entrée
    checkpoint: { type: Types.ObjectId, ref: 'Checkpoint' }, // point de contrôle Patrol couvert (optionnel)
    active: { type: Boolean, default: true },
    // Clé secrète chiffrée (AES-256-GCM) : le serveur doit la relire pour vérifier la signature
    secretEnc: { type: String, select: false },
    lastSeq: { type: Number, default: 0 }, // anti-rejeu : numéro de séquence strictement croissant
    lastSeenAt: Date,
    status: { type: String, enum: ['online', 'offline'], default: 'offline', index: true },
  },
  { timestamps: true }
);

SensorSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: (_d, ret) => {
    ret.id = ret._id?.toString();
    delete ret.secretEnc;
    return ret;
  },
});
module.exports = model('Sensor', SensorSchema);
