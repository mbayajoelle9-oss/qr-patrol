// Envoi de SMS / WhatsApp. Le fournisseur se choisit par la variable MESSAGING_PROVIDER :
//   log      : n'envoie rien, écrit dans les journaux du serveur (développement, par défaut hors production)
//   twilio   : SMS et WhatsApp via l'API REST de Twilio
//   webhook  : appelle une adresse HTTP de votre choix (passerelle SMS locale, agrégateur congolais, téléphone-passerelle…)
//   none     : aucun fournisseur configuré (par défaut en production) : les envois sont journalisés comme échoués
const config = require('../config');

const TIMEOUT_MS = 10000;

async function post(url, { headers, body }) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { method: 'POST', headers, body, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

const providers = {
  log: {
    name: 'log',
    async send({ to, text, channel }) {
      console.log(`[messaging:log] ${channel} -> ${to} : ${text}`);
      return { ok: true, id: 'log' };
    },
  },

  none: {
    name: 'none',
    async send() {
      return { ok: false, error: 'Aucun fournisseur de messages configuré (MESSAGING_PROVIDER)' };
    },
  },

  twilio: {
    name: 'twilio',
    async send({ to, text, channel }) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const token = process.env.TWILIO_AUTH_TOKEN;
      if (!sid || !token) return { ok: false, error: 'TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN manquants' };
      const form = new URLSearchParams();
      if (channel === 'whatsapp') {
        const from = process.env.TWILIO_WHATSAPP_FROM;
        if (!from) return { ok: false, error: 'TWILIO_WHATSAPP_FROM manquant' };
        form.set('To', `whatsapp:${to}`);
        form.set('From', `whatsapp:${from}`);
      } else {
        form.set('To', to);
        if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID);
        else if (process.env.TWILIO_SMS_FROM) form.set('From', process.env.TWILIO_SMS_FROM);
        else return { ok: false, error: 'TWILIO_SMS_FROM ou TWILIO_MESSAGING_SERVICE_SID manquant' };
      }
      form.set('Body', text);
      const res = await post(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.message || `HTTP ${res.status}` };
      return { ok: true, id: data.sid };
    },
  },

  webhook: {
    name: 'webhook',
    async send({ to, text, channel }) {
      const url = process.env.MESSAGING_WEBHOOK_URL;
      if (!url) return { ok: false, error: 'MESSAGING_WEBHOOK_URL manquant' };
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.MESSAGING_WEBHOOK_TOKEN) headers.Authorization = `Bearer ${process.env.MESSAGING_WEBHOOK_TOKEN}`;
      const res = await post(url, { headers, body: JSON.stringify({ to, text, channel }) });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const data = await res.json().catch(() => ({}));
      return { ok: true, id: data.id || data.messageId };
    },
  },
};

function currentProvider() {
  const wanted = (process.env.MESSAGING_PROVIDER || (config.isProd ? 'none' : 'log')).toLowerCase();
  return providers[wanted] || providers.none;
}

/** Envoie un message. Ne lève jamais d'erreur : retourne { ok, id?, error?, provider }. */
async function sendMessage({ to, text, channel = 'sms' }) {
  const provider = currentProvider();
  try {
    const r = await provider.send({ to, text, channel });
    return { ...r, provider: provider.name };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Délai dépassé' : e.message, provider: provider.name };
  }
}

module.exports = { sendMessage, currentProvider, providers };
