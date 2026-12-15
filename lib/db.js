// Database: SQLite through the libSQL client. Two ways to run:
//  - on your PC: a local file, data/mandi.db (default, nothing to set up)
//  - online (Render): a Turso cloud database. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
//    The server's own disk is wiped on every restart there, so the data must live in Turso.
//
// Safety features:
//  - Every save runs as one batch: all rows are saved, or none
//  - Local file: WAL journal (a crash or power cut mid-write never corrupts saved data), a daily backup copy in
//    data/backups/ (last 14 days kept), plus a second copy in BACKUP_COPY_DIR. On start-up the file is checked;
//    if it is damaged, the newest backup is restored.
//  - Turso: Turso keeps its own copies; `npm run backup:turso` downloads a full copy to this PC.
//
// Turso's free plan counts every row a query LOOKS AT. So queries here always go through an index
// (no full-table scans on page views), and answers are cached until the data changes (db.memo).

import { createClient } from '@libsql/client';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve('data');
const DB_FILE = path.join(DATA_DIR, 'mandi.db');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const KEEP_BACKUPS = 14;
const BATCH_STATEMENTS = 400; // statements sent to the database in one request

export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS prices (
    date TEXT NOT NULL,          -- YYYY-MM-DD (arrival date)
    market TEXT NOT NULL,        -- e.g. "Surat", "Bardoli(Kadod)"
    commodity TEXT NOT NULL,     -- Agmarknet name, e.g. "Bhindi(Ladies Finger)"
    variety TEXT NOT NULL DEFAULT '',
    grade TEXT NOT NULL DEFAULT '',
    min INTEGER, max INTEGER, modal INTEGER,   -- Rs per quintal
    source TEXT,                 -- which government dataset it came from
    fetched_at TEXT,
    PRIMARY KEY (date, market, commodity, variety, grade)
  );
  CREATE INDEX IF NOT EXISTS idx_item ON prices (market, commodity, date);
  CREATE INDEX IF NOT EXISTS idx_market_date ON prices (market, date);
  CREATE TABLE IF NOT EXISTS fetch_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL, job TEXT NOT NULL, ok INTEGER NOT NULL,
    rows INTEGER DEFAULT 0, error TEXT
  );
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  -- Retail prices you note down yourself (Blinkit, Instamart, local shops)
  CREATE TABLE IF NOT EXISTS retail_prices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,          -- YYYY-MM-DD
    commodity TEXT NOT NULL,     -- same name as in prices, so it links to the mandi rate
    source TEXT NOT NULL,        -- blinkit | instamart | local | local_organic
    variety TEXT NOT NULL,       -- regular | hybrid | organic | hybrid_organic
    pack_qty REAL NOT NULL,      -- e.g. 500
    pack_unit TEXT NOT NULL,     -- g | kg | pc | bunch
    price REAL NOT NULL,         -- Rs paid for the pack
    mrp REAL,                    -- optional: printed / struck-out price
    per_kg REAL,                 -- Rs per kg (empty for pieces and bunches)
    note TEXT,
    created_at TEXT NOT NULL,
    vendor INTEGER,              -- local shops: Vendor 1, 2, 3... per item per day (empty for Blinkit/Instamart)
    updated_at TEXT              -- set when you fix a row on the Edit log page
  );
  CREATE INDEX IF NOT EXISTS idx_retail ON retail_prices (commodity, date);
  CREATE INDEX IF NOT EXISTS idx_retail_date ON retail_prices (date);
`;

/** A small wrapper: plain-object rows, numbers for ids, and a cache that empties when data changes. */
class Db {
  constructor(client, { remote = false, file = false } = {}) {
    this.client = client;
    this.remote = remote;
    this.file = file;
    this.version = 0; // goes up whenever saved data changes
    this.cache = new Map();
  }

  async all(sql, args = []) {
    return (await this.client.execute({ sql, args })).rows.map((r) => ({ ...r }));
  }

  async get(sql, args = []) {
    return (await this.all(sql, args))[0] ?? null;
  }

  async run(sql, args = []) {
    return shapeResult(await this.client.execute({ sql, args }));
  }

  /** Runs statements as one write: all of them, or (on any error) none. */
  async batch(stmts) {
    if (!stmts.length) return [];
    const rs = await this.client.batch(stmts.map((s) => (typeof s === 'string' ? s : { sql: s.sql, args: s.args ?? [] })), 'write');
    return rs.map(shapeResult);
  }

  async exec(sql) {
    await this.client.executeMultiple(sql);
  }

  /** Call after saving data: cached answers are worked out again on the next visit. */
  changed() {
    this.version++;
  }

  /**
   * Cached answer of fn() (a promise). Worked out again when data changed (unless followChanges is false)
   * or when it is older than maxAgeMs.
   */
  memo(key, fn, { maxAgeMs = Infinity, followChanges = true } = {}) {
    const c = this.cache.get(key);
    if (c && (!followChanges || c.version === this.version) && Date.now() - c.at < maxAgeMs) return c.value;
    if (this.cache.size > 2000) this.cache.clear(); // many different dates/items asked for: start again
    const value = Promise.resolve().then(fn);
    this.cache.set(key, { version: this.version, at: Date.now(), value });
    value.catch(() => this.cache.delete(key)); // a failed query is not remembered
    return value;
  }

  close() {
    this.client.close();
  }
}

const shapeResult = (r) => ({ changes: r.rowsAffected, lastId: r.lastInsertRowid == null ? null : Number(r.lastInsertRowid) });
const fileUrl = (file) => 'file:' + file.replaceAll('\\', '/');

let remoteMode = false;

/**
 * Opens the database.
 *   demo: true          in memory only (no API key: made-up prices)
 *   url + authToken     a Turso database (libsql://...)
 *   otherwise           the local file data/mandi.db
 */
export async function openDatabase({ demo = false, url = '', authToken = '' } = {}) {
  let db;
  if (demo) {
    db = new Db(createClient({ url: ':memory:' }));
  } else if (url && !url.startsWith('file:')) {
    remoteMode = true;
    db = new Db(createClient({ url, authToken }), { remote: true });
  } else {
    db = new Db(await openLocalFile(), { file: true });
    // synchronous = FULL: once a save returns, it survives a power cut (prices you typed in are not re-downloadable)
    await db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA journal_size_limit = 67108864;');
  }
  await db.exec(SCHEMA);
  await migrate(db);
  return db;
}

async function openLocalFile() {
  mkdirSync(BACKUP_DIR, { recursive: true });
  // A missing file (new disk, data/ deleted) is restored from a backup too, not silently started empty
  const missing = !existsSync(DB_FILE);
  let client = missing ? null : await tryOpen(DB_FILE);
  if (client) return client;

  console.error(missing ? '[db] no database file yet, looking for a backup' : '[db] database is damaged or unreadable');
  if (!missing) {
    const bad = path.join(DATA_DIR, `mandi-corrupt-${Date.now()}.db`);
    renameSync(DB_FILE, bad);
    console.error(`[db] moved damaged file to ${bad}`);
  }
  // leftover journal files belong to the old file: they must not be applied to a restored backup
  for (const ext of ['-wal', '-shm']) rmSync(DB_FILE + ext, { force: true });
  // newest backup on this disk, or else the second copy (BACKUP_COPY_DIR), e.g. after a lost disk
  const local = listBackups().at(-1);
  const remote = copyDir ? listBackups(copyDir).at(-1) : null;
  const backup = local && (!remote || local >= remote) ? path.join(BACKUP_DIR, local) : remote ? path.join(copyDir, remote) : null;
  if (backup) {
    copyFileSync(backup, DB_FILE);
    console.error(`[db] restored from backup ${backup}`);
  } else {
    console.error('[db] no backup found, starting a new database (history will be downloaded again)');
  }
  return (await tryOpen(DB_FILE)) ?? createClient({ url: fileUrl(DB_FILE) });
}

async function tryOpen(file) {
  let client;
  try {
    client = createClient({ url: fileUrl(file) });
    const r = await client.execute('PRAGMA quick_check');
    if (r.rows[0]?.quick_check === 'ok') return client;
  } catch {
    // fall through
  }
  try { client?.close(); } catch { /* already closed */ } // must close, or Windows keeps the file locked
  return null;
}

/** Adds columns that newer versions of the app need to a database made by an older version. */
async function migrate(db) {
  for (const col of ['vendor INTEGER', 'updated_at TEXT']) {
    try {
      await db.run(`ALTER TABLE retail_prices ADD COLUMN ${col}`);
    } catch (err) {
      if (!/duplicate column/i.test(err.message)) throw err;
    }
  }
}

// ---------- writing ----------

const UPSERT_TAIL = `
  ON CONFLICT (date, market, commodity, variety, grade) DO UPDATE SET
    min = excluded.min, max = excluded.max, modal = excluded.modal,
    source = excluded.source, fetched_at = excluded.fetched_at
  WHERE prices.min IS NOT excluded.min OR prices.max IS NOT excluded.max
     OR prices.modal IS NOT excluded.modal OR prices.source IS NOT excluded.source`;
const COLS = 'INSERT INTO prices (date, market, commodity, variety, grade, min, max, modal, source, fetched_at)';
// an unchanged row is not written again (Turso counts every row written)
const UPSERT = `${COLS} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ${UPSERT_TAIL}`;
// the preliminary same-day feed never overwrites a day the official archive already has
const UPSERT_IF_NO_HISTORY = `${COLS} SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
  WHERE NOT EXISTS (SELECT 1 FROM prices WHERE date = ? AND market = ? AND commodity = ? AND source = 'history') ${UPSERT_TAIL}`;

/** Saves downloaded rows. Returns how many valid rows were processed. */
export async function saveRows(db, rows, source) {
  const now = new Date().toISOString();
  const stmts = [];
  const cleared = new Set();
  let saved = 0;
  let lastHistory = '';
  for (const r of rows) {
    if (!r.date || !r.market || !r.commodity || !r.modal) continue; // skip broken rows
    const values = [r.date, r.market, r.commodity, r.variety ?? '', r.grade ?? '', r.min ?? null, r.max ?? null, r.modal, source, now];
    if (source === 'current') {
      stmts.push({ sql: UPSERT_IF_NO_HISTORY, args: [...values, r.date, r.market, r.commodity] });
    } else {
      // One record per item per day: the official archive ("history") replaces the
      // preliminary same-day feed ("current"), which can label varieties differently.
      const k = `${r.date}|${r.market}|${r.commodity}`;
      if (source === 'history' && !cleared.has(k)) {
        stmts.push({ sql: "DELETE FROM prices WHERE date = ? AND market = ? AND commodity = ? AND source = 'current'", args: [r.date, r.market, r.commodity] });
        cleared.add(k);
      }
      stmts.push({ sql: UPSERT, args: values });
    }
    if (source === 'history' && r.date > lastHistory) lastHistory = r.date;
    saved++;
  }
  if (lastHistory) {
    stmts.push({
      // only written when it moves forward, so an unchanged download writes nothing
      sql: "INSERT INTO meta (key, value) VALUES ('last_history_date', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE excluded.value > meta.value",
      args: [lastHistory],
    });
  }
  let changes = 0;
  for (let i = 0; i < stmts.length; i += BATCH_STATEMENTS) {
    for (const r of await db.batch(stmts.slice(i, i + BATCH_STATEMENTS))) changes += r.changes;
  }
  if (changes) db.changed();
  return saved;
}

/** Fingerprint of the item-name rules (lib/names.js): renormalize only runs when they changed. */
export function namesVersion() {
  const text = readFileSync(new URL('./names.js', import.meta.url), 'utf8');
  return 'v1:' + createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * Re-applies the standard names (lib/names.js) to rows already saved.
 * Runs at start-up, but only when lib/names.js changed since the last time (it reads the whole table).
 */
export async function renormalize(db, canonicalName, cleanVariety) {
  const version = namesVersion();
  if ((await getMeta(db, 'names_version')) === version) return 0;
  const stmts = [];
  // 1. varieties first, while the original item name is still there to compare with
  const pairs = await db.all('SELECT DISTINCT commodity, variety FROM prices');
  for (const { commodity, variety } of pairs) {
    const v = cleanVariety(commodity, variety);
    if (v !== variety) stmts.push({ sql: 'UPDATE OR REPLACE prices SET variety = ? WHERE commodity = ? AND variety = ?', args: [v, commodity, variety] });
  }
  // 2. then item names (OR REPLACE: if the standard name already has that row, keep one)
  for (const raw of new Set(pairs.map((p) => p.commodity))) {
    const std = canonicalName(raw);
    if (std !== raw) stmts.push({ sql: 'UPDATE OR REPLACE prices SET commodity = ? WHERE commodity = ?', args: [std, raw] });
  }
  // 2b. retail prices you logged follow the same standard names, so they stay linked to the mandi rate
  for (const { commodity } of await db.all('SELECT DISTINCT commodity FROM retail_prices')) {
    const std = canonicalName(commodity);
    if (std !== commodity) stmts.push({ sql: 'UPDATE retail_prices SET commodity = ? WHERE commodity = ?', args: [std, commodity] });
  }
  // 3. a same-day feed row that duplicates another row with identical prices is removed
  stmts.push(`
    DELETE FROM prices WHERE source = 'current' AND variety != 'Other' AND EXISTS (
      SELECT 1 FROM prices p2 WHERE p2.date = prices.date AND p2.market = prices.market
        AND p2.commodity = prices.commodity AND p2.grade = prices.grade AND p2.variety = 'Other'
        AND p2.modal = prices.modal AND p2.min = prices.min AND p2.max = prices.max)`);
  stmts.push({ sql: "INSERT INTO meta (key, value) VALUES ('names_version', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", args: [version] });
  const results = await db.batch(stmts); // one batch: all renames happen, or none
  const changed = results.slice(0, -1).reduce((n, r) => n + r.changes, 0);
  if (changed) db.changed();
  return changed;
}

export async function logFetch(db, job, ok, rows = 0, error = null) {
  await db.batch([
    { sql: 'INSERT INTO fetch_log (at, job, ok, rows, error) VALUES (?, ?, ?, ?, ?)', args: [new Date().toISOString(), job, ok ? 1 : 0, rows, error] },
    'DELETE FROM fetch_log WHERE id <= (SELECT MAX(id) FROM fetch_log) - 500',
  ]);
}

export const getMeta = async (db, key) => (await db.get('SELECT value FROM meta WHERE key = ?', [key]))?.value ?? null;
export const setMeta = (db, key, value) =>
  db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, String(value)]);

// ---------- backups (local file only; Turso keeps its own, see npm run backup:turso) ----------

const BACKUP_NAME = /^mandi-\d{4}-\d{2}-\d{2}\.db$/;
const listBackups = (dir = BACKUP_DIR) =>
  existsSync(dir) ? readdirSync(dir).filter((f) => BACKUP_NAME.test(f)).sort() : [];

/** Today's date in India, so the backup file name matches the mandi's day. */
const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// ----- second copy somewhere else (BACKUP_COPY_DIR) -----

let copyDir = null;

/**
 * Sets the folder that gets a second copy of every backup and of retail-prices.csv.
 * Call it before openDatabase, so a lost data/ folder can be restored from there.
 * Returns a warning message when the folder is not set or cannot be used (the app still runs).
 */
export function setBackupCopyDir(dir) {
  copyDir = null;
  if (!dir) return 'BACKUP_COPY_DIR is not set: backups only exist on this disk';
  const full = path.resolve(dir);
  if (full === DATA_DIR || full.startsWith(DATA_DIR + path.sep)) {
    return `BACKUP_COPY_DIR (${full}) is inside data/: choose a folder on another disk or a synced cloud folder`;
  }
  try {
    mkdirSync(full, { recursive: true });
    accessSync(full, constants.W_OK);
  } catch (err) {
    return `BACKUP_COPY_DIR (${full}) cannot be written: ${err.message}`;
  }
  copyDir = full;
  return null;
}

/** Copies one file into BACKUP_COPY_DIR (temp name first, so a half-copied file never has the real name). */
export function copyOffsite(file, { keepPattern, keep } = {}) {
  if (!copyDir) return false;
  const target = path.join(copyDir, path.basename(file));
  copyFileSync(file, target + '.tmp');
  renameSync(target + '.tmp', target);
  if (keepPattern) {
    for (const f of readdirSync(copyDir).filter((x) => keepPattern.test(x)).sort().slice(0, -keep)) rmSync(path.join(copyDir, f));
  }
  return true;
}

/**
 * Makes today's backup copy once per day and deletes old ones, then puts a second copy in BACKUP_COPY_DIR.
 * force: make it again even if today's exists (e.g. right after the history import finished).
 * Does nothing with a Turso database.
 */
export async function dailyBackup(db, { force = false } = {}) {
  if (!db.file) return null;
  mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `mandi-${todayIST()}.db`;
  if (!force && listBackups().includes(name)) return null;
  const final = path.join(BACKUP_DIR, name);
  const tmp = path.join(BACKUP_DIR, `tmp-${Date.now()}.db`); // not matched by listBackups
  await db.run(`VACUUM INTO '${tmp.replaceAll('\\', '/').replaceAll("'", "''")}'`);
  renameSync(tmp, final); // replaces an older copy of today, if any
  for (const old of listBackups().slice(0, -KEEP_BACKUPS)) rmSync(path.join(BACKUP_DIR, old));
  try {
    if (copyOffsite(final, { keepPattern: BACKUP_NAME, keep: KEEP_BACKUPS })) console.log(`[backup] second copy saved in ${copyDir}`);
  } catch (err) {
    throw new Error(`backup ${name} saved on this disk, but the second copy failed: ${err.message}`);
  }
  return name;
}

/** Facts about backups for the admin status: newest file, its size and time. */
export function backupInfo() {
  if (remoteMode) return { turso: true, note: 'Data is in Turso. Download a copy with: npm run backup:turso' };
  const newest = listBackups().at(-1) ?? null;
  const st = newest ? statSync(path.join(BACKUP_DIR, newest)) : null;
  return { newest, bytes: st?.size ?? 0, savedAt: st?.mtime.toISOString() ?? null, secondCopyFolder: copyDir };
}
