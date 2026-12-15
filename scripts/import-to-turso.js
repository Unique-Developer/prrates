// Copies a local database file into your Turso database (once, before the first start on Render),
// so the server does not have to download the whole government archive again.
//
//   npm run import:turso                         copies data/mandi.db
//   npm run import:turso -- path/to/backup.db    copies another file, e.g. a backup
//   npm run import:turso -- --force              also when Turso already has data (replaces matching rows)
//
// Needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env.turso (see deploy/RENDER-TURSO.md).
// Uses about 400,000 of Turso's 10 million free monthly row writes.

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { openDatabase, namesVersion } from '../lib/db.js';

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const file = args.find((a) => !a.startsWith('--')) ?? 'data/mandi.db';
const { TURSO_DATABASE_URL: url = '', TURSO_AUTH_TOKEN: authToken = '' } = process.env;

if (!/^(libsql|https?|wss?):/.test(url) || !authToken) {
  console.error('Set TURSO_DATABASE_URL (libsql://...) and TURSO_AUTH_TOKEN in .env.turso first (see deploy/RENDER-TURSO.md).');
  process.exit(1);
}
if (!existsSync(file)) {
  console.error(`File not found: ${file}`);
  process.exit(1);
}

const src = new DatabaseSync(file, { readOnly: true });
const dst = await openDatabase({ url, authToken });

const has = async (table) => !!(await dst.get(`SELECT 1 x FROM ${table} LIMIT 1`));
if (!FORCE && ((await has('prices')) || (await has('retail_prices')))) {
  console.error('The Turso database already has prices. Prices added on the website would be mixed with this file.');
  console.error('Run again with --force only if you are sure (rows with the same key are replaced).');
  process.exit(1);
}

/** Copies one table: pages of `pageSize` rows, multi-row INSERT OR REPLACE, sent as one batch per page. */
async function copyTable(table, columns, { pageSize = 2000, perStatement = 200 } = {}) {
  const total = src.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
  const read = src.prepare(`SELECT rowid AS rid, ${columns.join(', ')} FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ${pageSize}`);
  const one = `(${columns.map(() => '?').join(', ')})`;
  let done = 0;
  for (let after = 0; ;) {
    const page = read.all(after);
    if (!page.length) break;
    const stmts = [];
    for (let i = 0; i < page.length; i += perStatement) {
      const chunk = page.slice(i, i + perStatement);
      stmts.push({
        sql: `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES ${chunk.map(() => one).join(', ')}`,
        args: chunk.flatMap((r) => columns.map((c) => r[c] ?? null)),
      });
    }
    await dst.batch(stmts);
    done += page.length;
    after = page.at(-1).rid;
    process.stdout.write(`\r  ${table}: ${done.toLocaleString('en-IN')} / ${total.toLocaleString('en-IN')}`);
  }
  console.log(total ? '' : `  ${table}: empty`);
}

console.log(`Copying ${file} to ${url}`);
await copyTable('prices', ['date', 'market', 'commodity', 'variety', 'grade', 'min', 'max', 'modal', 'source', 'fetched_at']);
await copyTable('retail_prices', ['id', 'date', 'commodity', 'source', 'variety', 'pack_qty', 'pack_unit', 'price', 'mrp', 'per_kg', 'note', 'created_at', 'vendor', 'updated_at'], { pageSize: 1000, perStatement: 100 });

// Settings: history import finished, admin login secret, and facts that save the server slow lookups
const meta = new Map(src.prepare('SELECT key, value FROM meta').all().map((m) => [m.key, m.value]));
const lastHistory = src.prepare("SELECT MAX(date) d FROM prices WHERE source = 'history'").get().d;
if (lastHistory) meta.set('last_history_date', lastHistory);
meta.set('names_version', namesVersion()); // names were already standardised by the app on this PC
await dst.batch([...meta].map(([key, value]) => ({ sql: 'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', args: [key, value] })));
console.log(`  meta: ${meta.size} settings`);

const check = await dst.get('SELECT (SELECT COUNT(*) FROM prices) p, (SELECT COUNT(*) FROM retail_prices) r');
console.log(`Done. Turso now has ${check.p.toLocaleString('en-IN')} mandi prices and ${check.r} retail prices.`);
src.close();
dst.close();
