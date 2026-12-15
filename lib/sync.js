// Background jobs that keep the database up to date. None of them can crash the app:
// every job catches its own errors, logs them, and is tried again later.
//
//  1. today     every REFRESH_MINUTES: today's rates (CURRENT dataset)
//               + saves the raw API answer to data/raw/YYYY-MM-DD.json as a backup
//  2. backfill  once: imports all history since 2014 (HISTORY dataset), page by page.
//               Remembers where it stopped, so a restart continues instead of starting over.
//  3. gaps      every 6 h: re-downloads the last days from HISTORY. If the app was off,
//               or a fetch failed on some day, those days are filled in automatically.
//  4. backup    once a day: copy of the database in data/backups/ (local database file only)

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fetchAll, fetchPage, cleanMarket, sleep } from './mandiApi.js';
import { saveRows, logFetch, getMeta, setMeta, dailyBackup } from './db.js';
import { canonicalName, cleanVariety } from './names.js';

const RAW_DIR = path.resolve('data', 'raw');
const KEEP_RAW_DAYS = 60;
const RETRY_MINUTES = 15;

export const status = {
  lastSuccess: null,
  lastError: null,
  backfill: { running: false, done: false, offset: 0, total: 0 },
  jobs: {},
};

const isoDay = (d = new Date()) => {
  // date in India time, so "today" matches the mandi's day
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
};
const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Runs a job safely: never throws, never runs twice at the same time. */
async function runJob(db, name, fn) {
  if (status.jobs[name]?.running) return false;
  status.jobs[name] = { running: true, startedAt: new Date().toISOString() };
  try {
    const rows = await fn();
    await logFetch(db, name, true, rows ?? 0);
    status.lastSuccess = new Date().toISOString();
    status.jobs[name] = { running: false, ok: true, at: status.lastSuccess, rows };
    return true;
  } catch (err) {
    console.error(`[${name}] failed: ${err.message}`);
    try { await logFetch(db, name, false, 0, err.message); } catch { /* db problem: still don't crash */ }
    status.lastError = { job: name, at: new Date().toISOString(), message: err.message };
    status.jobs[name] = { running: false, ok: false, at: status.lastError.at, error: err.message };
    return false;
  }
}

// ---------- 1. today's rates ----------

async function refreshToday(db, cfg) {
  const { rows, raw } = await fetchAll({ ...cfg, dataset: 'current' });
  const saved = await saveRows(db, rows, 'current');
  saveRawBackup(raw);
  console.log(`[today] saved ${saved} rows`);
  return saved;
}

function saveRawBackup(raw) {
  if (!raw.length) return;
  mkdirSync(RAW_DIR, { recursive: true });
  const file = path.join(RAW_DIR, `${isoDay()}.json`);
  const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify({ savedAt: new Date().toISOString(), records: raw }));
  renameSync(tmp, file); // rename is atomic: the file is either the old or the new version, never half-written
  const files = readdirSync(RAW_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const old of files.slice(0, -KEEP_RAW_DAYS)) rmSync(path.join(RAW_DIR, old));
}

// ---------- 2. full history import ----------

async function backfill(db, cfg) {
  if (await getMeta(db, 'backfill_done')) { status.backfill.done = true; return 0; }
  status.backfill.running = true;
  let offset = Number((await getMeta(db, 'backfill_offset')) ?? 0);
  let total = 0;
  let savedTotal = 0;
  try {
    while (true) {
      const page = await fetchPage({ ...cfg, dataset: 'history', offset, limit: 5000, sort: 'asc' });
      total = page.total;
      savedTotal += await saveRows(db, page.rows, 'history');
      offset += page.rows.length;
      await setMeta(db, 'backfill_offset', offset);
      Object.assign(status.backfill, { offset, total });
      console.log(`[backfill] ${offset.toLocaleString()} / ${total.toLocaleString()} rows`);
      if (page.rows.length === 0 || offset >= total) break;
      await sleep(1000); // be gentle with the free API
    }
    await setMeta(db, 'backfill_done', new Date().toISOString());
    status.backfill.done = true;
    // Today's backup may have been taken while the import was still running: take it again now
    try { console.log(`[backup] after import: ${await dailyBackup(db, { force: true })}`); } catch (err) { console.error(`[backup] after import failed: ${err.message}`); }
    return savedTotal;
  } finally {
    status.backfill.running = false;
  }
}

// ---------- 3. fill missing days ----------

async function fillGaps(db, cfg) {
  // Look back far enough to cover any time the app was switched off (max 400 days)
  // newest archive day saved (kept in meta by saveRows; the slow lookup only runs once, on an older database)
  let last = await getMeta(db, 'last_history_date');
  if (!last) {
    last = (await db.get("SELECT MAX(date) d FROM prices WHERE source = 'history'"))?.d ?? null;
    if (last) await setMeta(db, 'last_history_date', last);
  }
  const today = isoDay();
  const daysBack = last ? Math.min(400, Math.max(15, daysBetween(last, today) + 3)) : 15;
  let saved = 0;
  for (let i = daysBack; i >= 0; i--) {
    const date = addDays(today, -i);
    const { rows } = await fetchAll({ ...cfg, dataset: 'history', date });
    saved += await saveRows(db, rows, 'history');
    await sleep(500);
  }
  console.log(`[gaps] checked ${daysBack + 1} days, saved ${saved} rows`);
  return saved;
}

const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86_400_000);

// ---------- old JSON snapshots (from the first version of this app) ----------

async function importOldSnapshots(db) {
  const dir = path.resolve('data', 'snapshots');
  if (!existsSync(dir)) return;
  let n = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const rows = JSON.parse(readFileSync(path.join(dir, f), 'utf8')).map((r) => ({
      ...r,
      market: cleanMarket(r.market),
      commodity: canonicalName(r.commodity),
      variety: cleanVariety(r.commodity, r.variety),
    }));
    n += await saveRows(db, rows, 'current');
  }
  renameSync(dir, dir + '-imported');
  console.log(`[import] moved ${n} rows from old JSON snapshots into the database`);
}

// ---------- scheduler ----------

export async function startSync(db, cfg) {
  const minutes = Number(cfg.refreshMinutes) || 180;
  status.backfill.done = !!(await getMeta(db, 'backfill_done'));
  status.backfill.offset = Number((await getMeta(db, 'backfill_offset')) ?? 0);

  try { await importOldSnapshots(db); } catch (err) { console.error('[import] skipped:', err.message); }

  // today's rates: on start, then every N minutes; after a failure, retry sooner
  const today = async () => {
    const ok = await runJob(db, 'today', () => refreshToday(db, cfg));
    setTimeout(today, (ok ? minutes : RETRY_MINUTES) * 60_000);
  };

  // history import, then gap filling every 6 hours
  const history = async () => {
    const ok = await runJob(db, 'backfill', () => backfill(db, cfg));
    if (!ok) return setTimeout(history, RETRY_MINUTES * 60_000); // resumes from saved offset
    await runJob(db, 'gaps', () => fillGaps(db, cfg));
    setTimeout(history, 6 * 3600_000);
  };

  const backup = () => {
    if (!db.file) return; // Turso keeps its own copies
    runJob(db, 'backup', async () => { const f = await dailyBackup(db); if (f) console.log(`[backup] ${f}`); return 0; });
    setTimeout(backup, 3600_000);
  };

  today().then(history);
  setTimeout(backup, 60_000);
}
