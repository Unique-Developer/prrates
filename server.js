// Surat Mandi Rates — backend server
//  - keeps a database of every Surat district mandi price (see lib/db.js): a local file,
//    or a Turso cloud database when TURSO_DATABASE_URL is set (for hosting on Render)
//  - background jobs download new prices and fill gaps (see lib/sync.js)
//  - serves a JSON API and the website in /public
// Your API key stays here on the server; the browser never sees it.

import express from 'express';
import path from 'node:path';
import { openDatabase, saveRows, renormalize, setBackupCopyDir, backupInfo } from './lib/db.js';
import { marketSummary, totals, marketItems, marketRange, ratesOfDay, itemAtMarkets, itemHistory } from './lib/queries.js';
import { startSync, status as syncStatus } from './lib/sync.js';
import { describe, canonicalName, cleanVariety } from './lib/names.js';
import { dailySeries, itemStats } from './lib/stats.js';
import { buildDemoRows } from './lib/demo.js';
import { registerRetail } from './lib/retail.js';
import { securityHeaders, rateLimit, setupAuth } from './lib/security.js';
import { acquireLock } from './lib/lock.js';

const {
  DATA_GOV_API_KEY = '',
  PORT = 3000,
  STATE = 'Gujarat',
  DISTRICT = 'Surat',
  REFRESH_MINUTES = 180,
  ADMIN_PASSWORD = '',
  BACKUP_COPY_DIR = '',
  TRUST_PROXY = '',
  TURSO_DATABASE_URL = '',
  TURSO_AUTH_TOKEN = '',
} = process.env;

const MODE = DATA_GOV_API_KEY ? 'live' : 'demo';
const TURSO = MODE === 'live' && /^(libsql|https?|wss?):/.test(TURSO_DATABASE_URL);

// A bug or network problem must never take the whole site down.
process.on('unhandledRejection', (err) => console.error('[error] unhandled:', err));
process.on('uncaughtException', (err) => console.error('[error] uncaught:', err));

// Only one copy may use data/ (demo mode keeps everything in memory, Turso lives elsewhere)
if (MODE === 'live' && !TURSO) acquireLock();
const backupWarning = MODE === 'live' && !TURSO ? setBackupCopyDir(BACKUP_COPY_DIR) : null;
if (backupWarning) console.warn(`[backup] WARNING: ${backupWarning}. Set BACKUP_COPY_DIR in .env (see README).`);
if (TURSO) console.log(`[db] using Turso database ${TURSO_DATABASE_URL.replace(/\?.*$/, '')}`);
else if (MODE === 'live' && TURSO_DATABASE_URL) console.warn('[db] TURSO_DATABASE_URL should start with libsql:// — using the local file instead');

const db = await openDatabase({ demo: MODE === 'demo', url: TURSO ? TURSO_DATABASE_URL : '', authToken: TURSO_AUTH_TOKEN });
if (MODE === 'demo') await saveRows(db, buildDemoRows(), 'demo');
try {
  const n = await renormalize(db, canonicalName, cleanVariety);
  if (n) console.log(`[names] standardised ${n} saved rows`);
} catch (err) {
  console.error('[names] skipped:', err.message);
}
if (MODE === 'live') {
  startSync(db, { apiKey: DATA_GOV_API_KEY, state: STATE, district: DISTRICT, refreshMinutes: REFRESH_MINUTES })
    .catch((err) => console.error('[sync] could not start:', err.message));
}

// ---------- helpers ----------

export const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
/** Today's date in India (the server may run in another time zone, e.g. in the cloud). */
const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Markets that reported in the last 90 days, main Surat yard first. */
async function activeMarkets() {
  const all = (await marketSummary(db)).filter((m) => m.latest);
  if (!all.length) return [];
  const maxDate = all.reduce((m, r) => (r.latest > m ? r.latest : m), '');
  const isMain = (m) => m.market.toLowerCase() === DISTRICT.toLowerCase();
  return all
    .filter((r) => r.latest >= addDays(maxDate, -90))
    .map((r) => ({ market: r.market, slug: slugify(r.market), latestDate: r.latest, items: r.items }))
    .sort((a, b) => isMain(b) - isMain(a) || b.items - a.items);
}

async function findMarket(nameOrSlug) {
  const all = (await marketSummary(db)).map((r) => r.market);
  return all.find((m) => m === nameOrSlug || slugify(m) === nameOrSlug) ?? null;
}

async function findCommodity(market, nameOrSlug) {
  const all = (await marketItems(db, market)).map((r) => r.commodity);
  return all.find((c) => c === nameOrSlug || slugify(c) === nameOrSlug) ?? null;
}

// ---------- API ----------

const app = express();
app.disable('x-powered-by');
// Behind Render / Railway / Nginx set TRUST_PROXY=1, so visitors' real IPs and HTTPS are seen
if (TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(TRUST_PROXY) ? Number(TRUST_PROXY) : TRUST_PROXY);

// For uptime pings (keeps a free Render server awake): answers without touching the database
app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').type('text/plain').send('ok'));

app.use(securityHeaders);
app.use(express.static('public', { extensions: ['html'] })); // /retail serves retail.html
app.use('/api', rateLimit({ windowMs: 60_000, max: 300 }));
app.use(express.json({ limit: '20kb' }));

// Admin login: adding, editing and deleting prices needs ADMIN_PASSWORD
const auth = await setupAuth(app, db, { password: ADMIN_PASSWORD, persistent: MODE === 'live' });
const writeLimit = rateLimit({ windowMs: 60_000, max: 60, message: 'Too many changes in a minute. Please wait and try again.' });

// Retail prices you log yourself (Blinkit, Instamart, local shops) vs the mandi rate
await registerRetail(app, db, {
  mainMarket: async () => (await activeMarkets())[0]?.market ?? null,
  latestDate: async () => (await totals(db)).last,
  marketItems: (market) => marketItems(db, market),
  slugify, describe, addDays, todayIST,
  persistent: MODE === 'live', mirror: MODE === 'live' && !TURSO, guard: [writeLimit, auth.requireAdmin],
});

// Item page: /mandi/<item>/<market>, e.g. /mandi/beetroot/surat
app.get('/mandi/:item/:market', (req, res) => res.sendFile(path.resolve('public', 'item.html')));

// Public: what the home page needs. Logged-in admin also gets job details, errors and backup health.
app.get('/api/status', async (req, res) => {
  const { lastSuccess, lastError, backfill } = syncStatus;
  const out = {
    mode: MODE,
    district: DISTRICT,
    state: STATE,
    totals: await totals(db),
    sync: { lastSuccess, lastError: lastError ? { at: lastError.at } : null, backfill },
    markets: await activeMarkets(),
  };
  if (auth.isAdmin(req)) {
    Object.assign(out, {
      sync: syncStatus,
      recentFetches: await db.all('SELECT at, job, ok, rows, error FROM fetch_log ORDER BY id DESC LIMIT 10'),
      backup: { ...backupInfo(), warning: backupWarning },
    });
  }
  res.set('Cache-Control', 'no-store').json(out);
});

// Rates for one market on one date (default: latest), with change vs that item's previous report
app.get('/api/rates', async (req, res) => {
  const market = (await findMarket(req.query.market)) ?? (await activeMarkets())[0]?.market;
  const range = market ? await marketRange(db, market) : { first: null, last: null };
  if (!market || !range.last) return res.json({ market, date: null, rows: [] });

  // Default is TODAY (India time). If nothing was reported on the chosen day
  // (not published yet, Sunday, holiday), show the closest earlier day.
  const today = todayIST();
  const wanted = isDate(req.query.date) ? req.query.date : today;
  const date = wanted >= range.last ? range.last
    : (await db.memo(`day:${market}:${wanted}`, () => db.get('SELECT MAX(date) d FROM prices WHERE market = ? AND date <= ?', [market, wanted])))?.d ?? range.first;

  const rows = (await ratesOfDay(db, market, date)).map((r) => {
    const prev = r.prev_date ? { date: r.prev_date, modal: r.prev_modal } : null;
    const change = prev ? r.modal - prev.modal : null;
    return {
      ...describe(r.commodity),
      commodity: r.commodity, slug: slugify(r.commodity),
      variety: r.variety, grade: r.grade,
      min: r.min, max: r.max, modal: r.modal,
      prevModal: prev?.modal ?? null, prevDate: prev?.date ?? null,
      change, changePct: prev?.modal ? +((change / prev.modal) * 100).toFixed(1) : null,
    };
  }).sort((a, b) => a.en.localeCompare(b.en));

  res.json({
    market, marketSlug: slugify(market), date, requested: wanted, today, isToday: date === today,
    firstDate: range.first, lastDate: range.last,
    summary: {
      count: rows.length,
      up: rows.filter((r) => r.change > 0).length,
      down: rows.filter((r) => r.change < 0).length,
      same: rows.filter((r) => r.change === 0).length,
    },
    rows,
  });
});

// Everything for one item at one market (item page)
app.get('/api/item', async (req, res) => {
  const market = await findMarket(req.query.market);
  const commodity = market && (await findCommodity(market, req.query.item));
  if (!commodity) return res.status(404).json({ error: 'Item not found at this market' });

  const rows = await itemHistory(db, market, commodity);
  const series = dailySeries(rows);
  const stats = itemStats(series);
  const latestDate = stats.latest.date;

  const varieties = rows.filter((r) => r.date === latestDate);

  // Same item at the other markets in the district (their latest report in the last 30 days)
  const otherMarkets = (await itemAtMarkets(db, commodity, addDays(latestDate, -30)))
    .map((r) => ({ ...r, slug: slugify(r.market), here: r.market === market }));

  // Other items at this market (links)
  const since = addDays(latestDate, -60);
  const related = (await marketItems(db, market))
    .filter((r) => r.commodity !== commodity && r.latest >= since)
    .map((r) => ({ commodity: r.commodity, slug: slugify(r.commodity), ...describe(r.commodity) }))
    .sort((a, b) => a.en.localeCompare(b.en));

  res.json({
    mode: MODE,
    market, marketSlug: slugify(market),
    commodity, slug: slugify(commodity), ...describe(commodity),
    stats, series, varieties, otherMarkets, related,
  });
});

// Full history as a spreadsheet file
app.get('/api/item.csv', async (req, res) => {
  const market = await findMarket(req.query.market);
  const commodity = market && (await findCommodity(market, req.query.item));
  if (!commodity) return res.status(404).send('Not found');
  const rows = (await itemHistory(db, market, commodity)).toReversed();
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v);
  const csv = ['date,market,commodity,variety,grade,min_rs_per_quintal,max_rs_per_quintal,modal_rs_per_quintal',
    ...rows.map((r) => [r.date, market, commodity, r.variety, r.grade, r.min, r.max, r.modal].map(esc).join(','))].join('\n');
  res.attachment(`${slugify(commodity)}-${slugify(market)}-prices.csv`).type('text/csv').send(csv);
});

// Unknown /api address: a clear 404 instead of a web page
app.use('/api', (req, res) => res.status(404).json({ error: 'No such API address' }));

app.use((err, req, res, next) => {
  // Problems with the request itself (too large, broken JSON) are the visitor's, not a server error
  const status = Number(err.status ?? err.statusCode);
  if (status >= 400 && status < 500) {
    const msg = status === 413 ? 'Too much data in one request.' : status === 400 ? 'The request could not be read (broken JSON?).' : 'Bad request.';
    return res.status(status).json({ error: msg });
  }
  console.error('[api]', err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

const server = app.listen(PORT, () => {
  console.log(`Surat Mandi Rates running at http://localhost:${PORT}  (mode: ${MODE}${TURSO ? ', Turso' : ''})`);
  if (!auth.enabled) console.log('Editing prices is OFF until ADMIN_PASSWORD is set in .env.');
  if (MODE === 'demo') console.log('No DATA_GOV_API_KEY set: showing DEMO data. See README.md.');
});
server.on('error', (err) => {
  console.error(`[server] could not start on port ${PORT}: ${err.message}`);
  process.exit(1); // frees data/app.lock
});
