# Sentinelle : capteurs, caméras et alertes de sécurité (greffe sur QR Patrol)

## Ce qui a été ajouté (backend)
- **Modules par client** : `Organization.modules` (patrol, sentinel, security, shop, domotics, hospitality, care). Par défaut `['patrol']` : les clients existants ne changent pas. Seul le super admin modifie les modules (`PATCH /api/organizations/:id`). Un site peut restreindre (`Site.modules`).
- **Capteurs** : modèles `Sensor` et `SensorEvent` ; gestion par l'admin client via `/api/sensors` (module `sentinel` requis). La clé secrète n'est affichée qu'à la création (ou à la rotation).
- **Réception sécurisée** : `POST /api/ingest/events`, sans JWT. En-têtes `X-Sensor-Id`, `X-Sensor-Ts`, `X-Sensor-Sig` = HMAC-SHA256(clé, `ts.corps`). Horodatage à ±120 s, numéro de séquence strictement croissant (anti-rejeu), limitation de débit.
- **Règles d'alerte** (`services/sentinel.js`) :
  - présence ou mouvement quand le site est surveillé et qu'aucun agent n'est en ronde → alerte `intrusion` « à vérifier » ;
  - Wi-Fi **et** caméra dans la fenêtre de confirmation (90 s) → « Intrusion confirmée », niveau critique ;
  - bouton SOS braquage → alerte `panic` critique, jamais filtrée ;
  - capteur coupé ou sabotage → alertes `sensor_offline` et `sensor_tamper`.
- **Site** : `security.mode` (auto, armed, disarmed), `security.openHours` (horaires où la présence est normale), délais de répétition et de confirmation.
- Les alertes arrivent par le canal temps réel existant (`alert:new`, `alert:updated`) : la centrale les reçoit comme les autres.

## Installation
1. Copier les fichiers en conservant les chemins dans le dossier `backend`.
2. `npm run check` puis `npm run test:sentinel`.
3. Variable facultative `SENSOR_SECRET` (chiffre les clés des capteurs). Sans elle, la clé dérive de `QR_SECRET`. Ne pas la changer ensuite : les capteurs devraient être ré-enrôlés.
4. Activer les modules d'un client : `PATCH /api/organizations/:id` avec `{ "modules": ["patrol","sentinel","shop"] }`.

## Essai local
1. Créer un capteur : `POST /api/sensors` `{ siteId, name, kind: "wifi_node", zone }` puis noter `secret`.
2. `SENSOR_ID=... SENSOR_SECRET=... node scripts/sensor-simulator.js presence Réserve`
3. Réglez le site en `armed` pour voir l'alerte hors horaires.

## Reste à faire (étapes suivantes)
- Clips et photos de la caméra jointes aux alertes (`Alert.evidence`) via Frigate.
- Écrans : liste des alertes capteurs et réglages du site dans le web ; module activé ou non dans les menus.
- SMS et notification à la centrale, niveaux d'intervention (équipe, gardiennage, police).
- Passerelle côté site (lit les capteurs ESP32/RuView et signe les envois).

## Notifications SMS / WhatsApp et niveaux d'intervention

- Trois niveaux : **équipe interne**, **gardiennage**, **police**. Les contacts se gèrent dans « Intervention & contacts » (par société, ou par site).
- **Interne** : prévenu tout de suite (alertes critiques, et « présence à vérifier » si l'option du site est active).
- **Gardiennage** : prévenu si une alerte critique reste non prise en charge après `guardingDelayMin` (5 min par défaut). SOS braquage : immédiat.
- **Police** : uniquement si le site a `policeAgreement` (convention écrite, référence obligatoire dans l'écran). Délai `policeDelayMin` (15 min), SOS braquage : immédiat. Sans convention : jamais.
- Une alerte prise en charge (acquittée) arrête l'escalade ; un SOS déjà acquitté prévient quand même les niveaux immédiats non encore avertis.
- Chaque niveau n'est envoyé qu'une fois par alerte (réservation atomique). Tous les envois sont journalisés (`NotificationLog`, conservés 180 jours).
- Fournisseur : variable `MESSAGING_PROVIDER` = `log` | `twilio` | `webhook` | `none` (voir `.env.example`). En production sans fournisseur, les envois sont journalisés comme échoués. Vérifiez la couverture et le prix du fournisseur pour la RDC avant de vous engager.
- WhatsApp : les messages envoyés à l'initiative de l'entreprise exigent en général un modèle de message approuvé par le fournisseur ; le SMS est le canal le plus simple pour démarrer.
- Tests : `npm run test:notifier`.
