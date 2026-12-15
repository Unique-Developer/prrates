// Checks every saved price against the government archive (data.gov.in).
//
//   npm run verify          report only, changes nothing
//   npm run verify -- --fix  also repair: add missing rows, correct different ones, remove extra ones
//   npm run verify -- --names  also list every government item name and the name it is saved under
//
// It downloads the whole Surat district archive (~385,000 rows, about 10-15 minutes)
// and compares in both directions. It is safe to run while the app is running.
// Checks the local file data/mandi.db, or the Turso database when TURSO_DATABASE_URL is set:
//   node --env-file=.env --env-file=.env.turso scripts/verify.js
// (reads every saved row once: about 385,000 of Turso's 500 million free monthly reads)

import { fetchPage, sleep } from '../lib/mandiApi.js';
import { openDatabase, saveRows } from '../lib/db.js';

const FIX = process.argv.includes('--fix');
const { DATA_GOV_API_KEY: apiKey, STATE = 'Gujarat', DISTRICT = 'Surat' } = process.env;
if (!apiKey) { console.error('DATA_GOV_API_KEY is missing in .env'); process.exit(1); }

const { TURSO_DATABASE_URL = '', TURSO_AUTH_TOKEN = '' } = process.env;
const db = await openDatabase({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN });
console.log(`Checking ${TURSO_DATABASE_URL ? 'the Turso database' : 'data/mandi.db'}`);

const keyOf = (r) => [r.date, r.market, r.commodity, r.variety, r.grade].join('|');

// 1. download the whole archive
const api = new Map();          // key -> row
const rawNames = new Map();     // key -> Set of original commodity names (to spot name clashes)
const clashes = new Map();      // "Raw A" + "Raw B" -> count of days where both traded with different prices
const nameMap = new Map();      // "original name  →  saved name" -> rows
let zero = 0, offset = 0, total = 0;
console.log(`Downloading the archive for ${DISTRICT}, ${STATE}…`);
while (true) {
  const page = await fetchPage({ apiKey, dataset: 'history', state: STATE, district: DISTRICT, offset, limit: 5000, sort: 'asc' });
  total = page.total;
  page.rows.forEach((r, i) => {
    if (!r.date || !r.modal) { zero++; return; }
    const k = keyOf(r);
    const rr = page.raw[i];
    const raw = `${String(rr.Commodity).trim()} [${String(rr.Variety ?? '').trim()}]`;
    const mk = `${String(rr.Commodity).trim()}  →  ${r.commodity}`;
    nameMap.set(mk, (nameMap.get(mk) ?? 0) + 1);
    const prev = api.get(k);
    if (prev && (prev.modal !== r.modal || prev.min !== r.min || prev.max !== r.max)) {
      const names = [...rawNames.get(k), raw];
      if (new Set(names).size > 1) {
        const pair = [...new Set(names)].sort().join('  +  ');
        clashes.set(pair, (clashes.get(pair) ?? 0) + 1);
      }
    }
    api.set(k, r);
    if (!rawNames.has(k)) rawNames.set(k, new Set());
    rawNames.get(k).add(raw);
  });
  offset += page.rows.length;
  process.stdout.write(`\r  ${offset.toLocaleString('en-IN')} / ${total.toLocaleString('en-IN')} rows`);
  if (page.rows.length === 0 || offset >= total) break;
  await sleep(1000);
}
console.log('\n');

// 2. compare
const lastArchiveDay = [...api.values()].reduce((m, r) => (r.date > m ? r.date : m), '');
const missing = [], different = [], extra = [];
// every saved row, read once in pages (one request per row would take hours with Turso)
const saved = new Map();
for (let after = 0; ;) {
  const page = await db.all('SELECT rowid AS rid, date, market, commodity, variety, grade, min, max, modal, source FROM prices WHERE rowid > ? ORDER BY rowid LIMIT 20000', [after]);
  if (!page.length) break;
  for (const r of page) saved.set(keyOf(r), r);
  after = page.at(-1).rid;
}
for (const [k, r] of api) {
  const s = saved.get(k);
  if (!s) missing.push(r);
  else if (s.min !== r.min || s.max !== r.max || s.modal !== r.modal) different.push({ ...r, saved: s });
}
// rows we have that the archive does not (today's live feed is newer than the archive: skipped)
for (const [k, s] of saved) {
  if (s.date <= lastArchiveDay && !api.has(k)) { const { rid, ...row } = s; extra.push(row); }
}

const ok = api.size - missing.length - different.length;
console.log('RESULT');
console.log(`  archive rows:              ${total.toLocaleString('en-IN')}`);
console.log(`  rows without a price:      ${zero.toLocaleString('en-IN')} (skipped, nothing to show)`);
console.log(`  same item twice in a day:  ${(total - zero - api.size).toLocaleString('en-IN')} (identical duplicates or spelling clashes)`);
console.log(`  unique prices to check:    ${api.size.toLocaleString('en-IN')}`);
console.log(`  ✔ match exactly:           ${ok.toLocaleString('en-IN')}`);
console.log(`  ✘ missing in database:     ${missing.length}`);
console.log(`  ✘ different in database:   ${different.length}`);
console.log(`  ✘ extra in database:       ${extra.length} (not in archive, up to ${lastArchiveDay})`);
if (clashes.size) {
  console.log('\nNAME CLASHES: two different products saved under one name on the same day.');
  console.log('Give them separate entries in lib/names.js, restart the app, then run with --fix:');
  for (const [pair, n] of [...clashes].sort((a, b) => b[1] - a[1])) console.log(`  ${n} days  ${pair}`);
}
if (process.argv.includes('--names')) {
  console.log('\nNAME MAP (government name  →  saved as, rows):');
  for (const [m, n] of [...nameMap].sort((a, b) => a[0].split('→')[1].localeCompare(b[0].split('→')[1]))) console.log(`  ${m}   (${n})`);
}
const show = (label, list) => list.slice(0, 5).forEach((r) => console.log(`  ${label}`, JSON.stringify(r)));
show('missing:', missing); show('different:', different); show('extra:', extra);

// 3. repair
if (FIX && (missing.length || different.length || extra.length)) {
  await saveRows(db, [...missing, ...different], 'history');
  await db.batch(extra.map((s) => ({
    sql: 'DELETE FROM prices WHERE date=? AND market=? AND commodity=? AND variety=? AND grade=?',
    args: [s.date, s.market, s.commodity, s.variety, s.grade],
  })));
  console.log(`\nFIXED: added ${missing.length}, corrected ${different.length}, removed ${extra.length} rows.`);
} else if (!FIX && (missing.length || different.length || extra.length)) {
  console.log('\nRun  npm run verify -- --fix  to repair these.');
} else {
  console.log('\nAll saved historical prices match the government archive.');
}
db.close();
