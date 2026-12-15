// Security for the public website:
//  - securityHeaders: browser protections (no framing, no sniffing, strict script sources, HTTPS pinning)
//  - rateLimit: limits how many requests one visitor (IP address) can make per time window
//  - setupAuth: one admin password (ADMIN_PASSWORD in .env) protects everything that changes data.
//    Logging in sets a signed cookie for 30 days; reading rates stays public.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getMeta, setMeta } from './db.js';

// ---------- headers ----------

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com", // service worker caches the fonts
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  // Only over HTTPS: tells browsers to always use HTTPS for this site from now on
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

// ---------- rate limiting ----------

/**
 * Allows `max` requests per `windowMs` per IP address; more get "429 Too many requests".
 * Kept in memory (fine for one server). Behind a proxy (Render, Nginx) set TRUST_PROXY=1,
 * otherwise every visitor looks like the proxy's IP and they all share one limit.
 */
export function rateLimit({ windowMs, max, message = 'Too many requests. Please wait a minute and try again.' }) {
  const hits = new Map(); // ip -> { count, resetAt }
  setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (h.resetAt <= now) hits.delete(ip);
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip ?? 'unknown';
    let h = hits.get(ip);
    if (!h || h.resetAt <= now) { h = { count: 0, resetAt: now + windowMs }; hits.set(ip, h); }
    h.count++;
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

// ---------- admin login ----------

const COOKIE = 'mr_admin';
const SESSION_DAYS = 30;
export const MIN_PASSWORD = 10;

const sha256 = (s) => createHash('sha256').update(String(s)).digest();
const sameText = (a, b) => timingSafeEqual(sha256(a), sha256(b)); // constant time: no guessing by timing

function readCookie(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/**
 * Adds /api/session, /api/login, /api/logout and returns { requireAdmin, isAdmin }.
 * persistent: in live mode the signing secret is kept in the database, so logins survive a restart.
 * Changing ADMIN_PASSWORD logs everyone out (the password is part of the signing key).
 */
export async function setupAuth(app, db, { password, persistent }) {
  const enabled = typeof password === 'string' && password.length >= MIN_PASSWORD;
  if (!enabled) {
    console.warn(`[auth] ADMIN_PASSWORD is missing or shorter than ${MIN_PASSWORD} characters: adding, editing and deleting prices is switched OFF. Set it in .env and restart.`);
  }

  let secret = persistent ? await getMeta(db, 'session_secret') : null;
  if (!secret) {
    secret = randomBytes(32).toString('hex');
    if (persistent) await setMeta(db, 'session_secret', secret);
  }
  const key = createHmac('sha256', secret).update(enabled ? password : '').digest();
  const sign = (exp) => createHmac('sha256', key).update(String(exp)).digest('base64url');

  const isAdmin = (req) => {
    if (!enabled) return false;
    const token = readCookie(req, COOKIE);
    if (!token) return false;
    const [exp, sig] = token.split('.');
    if (!(Number(exp) > Date.now()) || !sig) return false;
    const want = sign(exp);
    return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  };

  const setCookie = (req, res, value, maxAgeSec) => {
    res.append('Set-Cookie', [
      `${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`,
      ...(req.secure ? ['Secure'] : []),
    ].join('; '));
  };

  /**
   * Blocks the request unless the admin is logged in. Also refuses requests sent from
   * other websites (Origin check), on top of the SameSite cookie.
   */
  const requireAdmin = (req, res, next) => {
    const origin = req.get('origin');
    let originHost = null;
    try { originHost = origin ? new URL(origin).host : null; } catch { originHost = 'invalid'; } // e.g. "null"
    if (origin && originHost !== req.get('host')) {
      return res.status(403).json({ error: 'Requests from other websites are not allowed.' });
    }
    if (!enabled) return res.status(403).json({ error: `Editing is switched off: set ADMIN_PASSWORD (at least ${MIN_PASSWORD} characters) in .env and restart the app.` });
    if (!isAdmin(req)) return res.status(401).json({ error: 'Please log in first (Log in box at the top of the page).' });
    next();
  };

  const loginLimit = rateLimit({ windowMs: 15 * 60_000, max: 10, message: 'Too many login attempts. Wait 15 minutes and try again.' });

  app.get('/api/session', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ loggedIn: isAdmin(req), loginEnabled: enabled });
  });

  app.post('/api/login', loginLimit, (req, res) => {
    if (!enabled) return res.status(403).json({ error: `Login is switched off: set ADMIN_PASSWORD (at least ${MIN_PASSWORD} characters) in .env and restart the app.` });
    const given = req.body?.password;
    if (typeof given !== 'string' || !sameText(given, password)) {
      console.warn(`[auth] failed login from ${req.ip}`);
      return res.status(401).json({ error: 'Wrong password.' });
    }
    const exp = Date.now() + SESSION_DAYS * 86_400_000;
    setCookie(req, res, `${exp}.${sign(exp)}`, SESSION_DAYS * 86_400);
    res.json({ loggedIn: true });
  });

  app.post('/api/logout', (req, res) => {
    setCookie(req, res, '', 0);
    res.json({ loggedIn: false });
  });

  return { requireAdmin, isAdmin, enabled };
}
