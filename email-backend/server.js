'use strict';

require('dotenv').config();
const express   = require('express');
const cors      = require('cors');
const helmet    = require('helmet');
const nodemailer= require('nodemailer');
const crypto    = require('crypto');

const app = express();

/* ── Middlewares ── */
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'"],
      styleSrc:   ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc:    ["'self'", "https://fonts.gstatic.com"],
      imgSrc:     ["'self'", "data:"],
      connectSrc: ["'self'"]
    }
  }
}));

/* ============================================================
   CONFIGURATION CORS CORRIGÉE - Autorise Live Server (5500)
   ============================================================ */
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:8080',
  'http://127.0.0.1:5500',
  'http://localhost:5500'
];

app.use(cors({
  origin: function (origin, cb) {
    // Autoriser les requêtes sans origin (ex: Postman, apps mobiles)
    if (!origin) return cb(null, true);
    if (allowedOrigins.indexOf(origin) !== -1) {
      return cb(null, true);
    }
    console.warn('CORS refusé pour :', origin);
    cb(new Error('CORS refusé : ' + origin));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 3000;

/* ════════════════════════════════════════════════════════
   Utilitaires
   ════════════════════════════════════════════════════════ */
function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

/* Rate limiting simple (en mémoire) */
const loginAttempts = new Map();
const MAX_ATTEMPTS = 10;
const WINDOW_MS    = 15 * 60 * 1000; // 15 min

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip) || { count: 0, firstAt: now };
  if (now - rec.firstAt > WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, firstAt: now });
    return true;
  }
  if (rec.count >= MAX_ATTEMPTS) return false;
  rec.count++;
  loginAttempts.set(ip, rec);
  return true;
}

/* ════════════════════════════════════════════════════════
   SUPER ADMIN — chargé depuis .env UNIQUEMENT
   ════════════════════════════════════════════════════════ */
function getSuperAdminCredentials() {
  const email = (process.env.SUPER_ADMIN_EMAIL || '').toLowerCase().trim();
  const hash  = (process.env.SUPER_ADMIN_PASSWORD_HASH || '').trim();
  if (!email || !hash) {
    console.warn('⚠  SUPER_ADMIN_EMAIL ou SUPER_ADMIN_PASSWORD_HASH non défini dans .env');
  }
  return { email, hash };
}

/* ════════════════════════════════════════════════════════
   ROUTE : Authentification
   POST /api/auth/login
   Body: { email: string, passwordHash: string }
   ════════════════════════════════════════════════════════ */
app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.connection.remoteAddress;

  if (!checkRateLimit(ip)) {
    return res.status(429).json({ ok: false, error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
  }

  const { email, passwordHash } = req.body || {};
  if (!email || !passwordHash) {
    return res.status(400).json({ ok: false, error: 'Données manquantes' });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const sa = getSuperAdminCredentials();

  if (normalizedEmail === sa.email && passwordHash === sa.hash) {
    return res.json({
      ok: true,
      role: 'super_admin',
      email: normalizedEmail,
      displayName: process.env.SUPER_ADMIN_DISPLAY_NAME || 'Super Administrateur'
    });
  }

  /* Pour les admins/visiteurs secondaires, leur hash est stocké côté client
     (localStorage) — le backend redirige vers l'authentification client.
     Retourner 401 afin que app.js utilise son fallback localStorage. */
  return res.status(401).json({ ok: false, error: 'Identifiants incorrects' });
});

/* ════════════════════════════════════════════════════════
   ROUTE : Génération du hash (utilitaire setup)
   POST /api/auth/hash  — désactiver en production !
   Body: { password: string }
   ════════════════════════════════════════════════════════ */
if (process.env.NODE_ENV !== 'production') {
  app.post('/api/auth/hash', (req, res) => {
    const { password } = req.body || {};
    if (!password) return res.status(400).json({ error: 'password manquant' });
    return res.json({ hash: sha256(password) });
  });
}

/* ════════════════════════════════════════════════════════
   ROUTE : Envoi d'emails groupés
   POST /send-email
   Body: { to: string[], subject: string, message: string }
   ════════════════════════════════════════════════════════ */
function getTransporter() {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  return nodemailer.createTransport({
    host, port,
    secure: port === 465,
    auth: { user, pass }
  });
}

app.post('/send-email', async (req, res) => {
  try {
    const { to, subject, message } = req.body || {};
    if (!Array.isArray(to) || !to.length) return res.status(400).json({ error: 'Paramètre "to" invalide' });
    if (!subject || !message) return res.status(400).json({ error: 'Objet ou message manquant' });

    const transporter = getTransporter();
    if (!transporter) return res.status(500).json({ error: 'SMTP non configuré. Vérifiez le fichier .env.' });

    const from = process.env.FROM_EMAIL || process.env.SMTP_USER;
    const info = await transporter.sendMail({
      from,
      to: to.filter(Boolean).join(','),
      subject,
      text: message,
      html: message.replace(/\n/g, '<br>')
    });
    return res.json({ ok: true, messageId: info.messageId, count: to.length });
  } catch (err) {
    console.error('send-email error', err.message);
    return res.status(500).json({ error: 'Erreur serveur lors de l\'envoi' });
  }
});

/* ════════════════════════════════════════════════════════
   ROUTE : WhatsApp groupé (Twilio ou liens wa.me)
   POST /send-whatsapp
   Body: { numbers: string[], message: string }
   ════════════════════════════════════════════════════════ */
app.post('/send-whatsapp', async (req, res) => {
  try {
    const { numbers, message } = req.body || {};
    if (!Array.isArray(numbers) || !numbers.length) return res.status(400).json({ error: 'Numéros manquants' });
    if (!message) return res.status(400).json({ error: 'Message manquant' });

    const sid   = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from  = process.env.TWILIO_WHATSAPP_FROM;

    if (sid && token && from) {
      const twilio = require('twilio')(sid, token);
      const sends = numbers.map(n => {
        const num = (n || '').replace(/[^0-9+]/g, '');
        const to  = (num.startsWith('+') ? num : '+' + num);
        return twilio.messages.create({ from: 'whatsapp:' + from, to: 'whatsapp:' + to, body: message });
      });
      const results = await Promise.all(sends);
      return res.json({ ok: true, sent: results.length });
    }

    /* Fallback : liens wa.me pour envoi manuel */
    const waLinks = numbers.map(n => {
      const num = (n || '').replace(/[^0-9]/g, '');
      return 'https://wa.me/' + num + '?text=' + encodeURIComponent(message);
    });
    return res.json({ ok: true, waLinks });
  } catch (err) {
    console.error('send-whatsapp error', err.message);
    return res.status(500).json({ error: 'Erreur serveur WhatsApp' });
  }
});

app.get('/', (_req, res) => res.json({ ok: true, service: 'DMWM Panel Backend', version: '2.0.0' }));

app.listen(PORT, () => {
  console.log(`\n✅  DMWM Backend démarré sur http://localhost:${PORT}`);
  console.log(`   Super admin email : ${process.env.SUPER_ADMIN_EMAIL || '⚠  non défini'}`);
  console.log(`   SMTP host         : ${process.env.SMTP_HOST || '⚠  non configuré'}`);
  console.log(`   CORS autorise     : ${allowedOrigins.join(', ')}\n`);
});