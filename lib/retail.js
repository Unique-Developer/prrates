// Retail price log: prices you note down yourself from Blinkit, Instamart and local shops,
// compared with the wholesale mandi rate for the same item on the same day.
//
// Safety: every save is one batch (all rows or none). With the local database file, after each change a
// plain CSV copy of the whole log is rewritten to data/retail-prices.csv (readable in Excel even if the
// database is ever lost), and copied to BACKUP_COPY_DIR when that is set. With Turso the server's disk is
// wiped on restart, so there is no file copy: use "Download CSV" or npm run backup:turso.
// Adding, editing and deleting go through `guard` (login check + rate limit, see lib/security.js).

import { renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { copyOffsite } from './db.js';
import { mandiRatesOn } from './queries.js';

const MIRROR_FILE = path.resolve('data', 'retail-prices.csv');

export const SOURCES = {
  blinkit: 'Blinkit',
  instamart: 'Instamart',
  local: 'Local retail',
  local_organic: 'Local organic',
};
export const VARIETIES = {
  regular: 'Regular',
  hybrid: 'Hybrid',
  organic: 'Organic',
  hybrid_organic: 'Hybrid organic',
};
const UNITS = ['g', 'kg', 'pc', 'bunch'];
/** Shops where you may visit several vendors a day: each save of an item gets the next vendor number. */
export const VENDOR_SOURCES = new Set(['local', 'local_organic']);

/** Rs per kg for a pack, or null when the pack is sold by piece or bunch. */
export function perKg(price, qty, unit) {
  if (unit === 'kg') return round2(price / qty);
  if (unit === 'g') return round2((price / qty) * 1000);
  return null;
}
const round2 = (n) => Math.round(n * 100) / 100;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/**
 * Adds the /api/retail/* routes.
 * mainMarket(): the district's main mandi (e.g. "Surat"), used for the wholesale comparison.
 * latestDate(): newest mandi report date; marketItems(market): items of a market with their latest date.
 * persistent: false in demo mode, where the database only lives in memory: saving is then refused,
 * so no price you type is ever silently lost on restart.
 * mirror: keep data/retail-prices.csv up to date (local database file only).
 */
export async function registerRetail(app, db, {
  mainMarket, latestDate, marketItems, slugify, describe, addDays, todayIST, persistent = true, mirror = persistent, guard = [],
}) {
  const NOT_SAVED = 'Demo mode: prices cannot be saved because the app has no data.gov.in API key (.env), so its database only lives in memory. Add the key and restart.';

  /**
   * Mandi rate (Rs/kg) of each (item, date) pair at the main mandi: the average modal price of its last
   * report up to 7 days before that date. One query for all pairs. Returns (commodity, date) -> rate or null.
   */
  async function mandiRates(pairs) {
    const market = await mainMarket();
    const found = market && pairs.length ? await mandiRatesOn(db, market, pairs) : new Map();
    return (commodity, date) => {
      const r = found.get(`${commodity}|${date}`);
      return r ? { market, marketSlug: slugify(market), date: r.date, perKg: r.modal / 100, minPerKg: r.min / 100, maxPerKg: r.max / 100 } : null;
    };
  }

  const findRetailItem = async (nameOrSlug) => (await db.all('SELECT DISTINCT commodity FROM retail_prices'))
    .map((r) => r.commodity).find((c) => c === nameOrSlug || slugify(c) === nameOrSlug) ?? null;

  const shape = (r) => ({
    id: r.id, date: r.date, commodity: r.commodity, slug: slugify(r.commodity),
    source: r.source, sourceLabel: SOURCES[r.source] ?? r.source,
    variety: r.variety, varietyLabel: VARIETIES[r.variety] ?? r.variety,
    packQty: r.pack_qty, packUnit: r.pack_unit, price: r.price, mrp: r.mrp, perKg: r.per_kg, note: r.note,
    vendor: r.vendor ?? null, createdAt: r.created_at, updatedAt: r.updated_at ?? null,
  });

  const nextVendor = async (date, commodity, source) => (VENDOR_SOURCES.has(source)
    ? ((await db.get('SELECT MAX(vendor) v FROM retail_prices WHERE date = ? AND commodity = ? AND source = ?', [date, commodity, source]))?.v ?? 0) + 1
    : null);

  // Which vendor number the next save of this item at this shop on this day will get
  app.get('/api/retail/next-vendor', async (req, res) => {
    const { date, commodity, source } = req.query;
    res.json({ vendor: isDate(date) && typeof commodity === 'string' ? await nextVendor(date, commodity, source) : null });
  });

  // Items to choose from: everything the main mandi reported in the last year, plus anything already logged
  app.get('/api/retail/items', async (req, res) => {
    const market = await mainMarket();
    const since = addDays((await latestDate()) ?? todayIST(), -365);
    const used = new Map((await db.all('SELECT commodity, COUNT(*) n FROM retail_prices GROUP BY commodity')).map((r) => [r.commodity, r.n]));
    const names = new Set([
      ...(market ? await marketItems(market) : []).filter((r) => r.latest >= since).map((r) => r.commodity),
      ...used.keys(),
    ]);
    const items = [...names]
      .map((c) => ({ commodity: c, slug: slugify(c), ...describe(c), used: used.get(c) ?? 0 }))
      .filter((i) => i.category !== 'grain' || i.used)
      .sort((a, b) => b.used - a.used || a.en.localeCompare(b.en));
    res.json({ market, canSave: persistent, sources: SOURCES, varieties: VARIETIES, units: UNITS, items });
  });

  // Everything logged on one day, grouped by item, with the mandi rate next to it
  app.get('/api/retail/day', async (req, res) => {
    const date = isDate(req.query.date) ? req.query.date : todayIST();
    const rows = (await db.all('SELECT * FROM retail_prices WHERE date = ? ORDER BY commodity, source, vendor, variety, id', [date])).map(shape);
    const mandiRate = await mandiRates(rows.map((r) => [r.commodity, date]));
    const byItem = new Map();
    for (const r of rows) {
      if (!byItem.has(r.commodity)) {
        byItem.set(r.commodity, { commodity: r.commodity, slug: r.slug, ...describe(r.commodity), mandi: mandiRate(r.commodity, date), entries: [] });
      }
      byItem.get(r.commodity).entries.push(r);
    }
    const days = await db.all('SELECT date, COUNT(*) n FROM retail_prices GROUP BY date ORDER BY date DESC LIMIT 60');
    res.json({ date, today: todayIST(), sources: SOURCES, varieties: VARIETIES, items: [...byItem.values()].sort((a, b) => a.en.localeCompare(b.en)), days });
  });

  // History of one item (item page)
  app.get('/api/retail/item', async (req, res) => {
    const commodity = await findRetailItem(req.query.item);
    if (!commodity) return res.json({ entries: [] });
    const rows = (await db.all('SELECT * FROM retail_prices WHERE commodity = ? ORDER BY date DESC, source, vendor, variety, id LIMIT 300', [commodity])).map(shape);
    const mandiRate = await mandiRates(rows.map((r) => [commodity, r.date]));
    for (const r of rows) r.mandi = mandiRate(commodity, r.date);
    res.json({ commodity, sources: SOURCES, varieties: VARIETIES, entries: rows });
  });

  /**
   * Saves one price, or several at once:
   *   { date, commodity, source, variety, packQty, packUnit, price, mrp? }
   *   { date, commodity, source, entries: [{ variety, packQty, packUnit, price, mrp? }, ...] }
   * All rows are saved, or none (a mistake in one row saves nothing).
   */
  app.post('/api/retail', ...guard, async (req, res) => {
    if (!persistent) return res.status(409).json({ error: NOT_SAVED });
    const b = req.body ?? {};
    const date = isDate(b.date) ? b.date : null;
    const errors = [];
    if (!date) errors.push('date');
    if (!b.commodity || typeof b.commodity !== 'string' || b.commodity.length > 80) errors.push('item');
    if (!SOURCES[b.source]) errors.push('shop');
    const list = Array.isArray(b.entries) ? b.entries : [b];
    if (!list.length || list.length > 30) errors.push('number of rows');

    const rows = list.map((e, i) => {
      const n = list.length > 1 ? ` (row ${i + 1})` : '';
      const price = Number(e.price), qty = Number(e.packQty);
      const mrp = e.mrp === '' || e.mrp == null ? null : Number(e.mrp);
      if (!VARIETIES[e.variety]) errors.push('type' + n);
      if (!UNITS.includes(e.packUnit)) errors.push('pack unit' + n);
      if (!(qty > 0)) errors.push('pack size' + n);
      if (!(price > 0)) errors.push('price' + n);
      if (mrp != null && !(mrp > 0)) errors.push('MRP' + n);
      const note = typeof e.note === 'string' ? e.note.trim().slice(0, 200) || null : null;
      return { variety: e.variety, qty, unit: e.packUnit, price, mrp, note };
    });
    if (errors.length) return res.status(400).json({ error: `Please check: ${errors.join(', ')}` });

    const now = new Date().toISOString();
    const commodity = b.commodity.trim();
    // One save = one vendor: all its rows share the number. Only the logged-in admin saves,
    // so two saves of the same item at the same shop in the same instant do not happen.
    const vendor = await nextVendor(date, commodity, b.source);
    const results = await db.batch(rows.map((r) => ({
      sql: `INSERT INTO retail_prices (date, commodity, source, variety, pack_qty, pack_unit, price, mrp, per_kg, note, created_at, vendor)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [date, commodity, b.source, r.variety, r.qty, r.unit, r.price, r.mrp, perKg(r.price, r.qty, r.unit), r.note, now, vendor],
    })));
    const ids = results.map((r) => r.lastId);
    await writeMirror();
    const byId = new Map((await db.all(`SELECT * FROM retail_prices WHERE id IN (${ids.map(() => '?').join(', ')})`, ids)).map((r) => [r.id, r]));
    const saved = ids.map((id) => shape(byId.get(id)));
    res.status(201).json(Array.isArray(b.entries) ? { saved } : saved[0]);
  });

  app.delete('/api/retail/:id', ...guard, async (req, res) => {
    if (!persistent) return res.status(409).json({ error: NOT_SAVED });
    const { changes } = await db.run('DELETE FROM retail_prices WHERE id = ?', [Number(req.params.id)]);
    if (changes) await writeMirror();
    res.status(changes ? 204 : 404).end();
  });

  /**
   * Fixes a price saved by mistake. Send the full row:
   *   { date, commodity, source, variety, packQty, packUnit, price, mrp?, vendor? }
   * Vendor (local shops only): the number you give; if empty, the row keeps its number when it stays
   * on the same day/item/shop, otherwise it becomes the next vendor there. Other shops have no vendor.
   */
  app.put('/api/retail/:id', ...guard, async (req, res) => {
    if (!persistent) return res.status(409).json({ error: NOT_SAVED });
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM retail_prices WHERE id = ?', [id]);
    if (!old) return res.status(404).json({ error: 'This price no longer exists (deleted?). Reload the page.' });
    const b = req.body ?? {};
    const date = isDate(b.date) ? b.date : null;
    const price = Number(b.price), qty = Number(b.packQty);
    const mrp = b.mrp === '' || b.mrp == null ? null : Number(b.mrp);
    const vendorIn = b.vendor === '' || b.vendor == null ? null : Number(b.vendor);
    const errors = [];
    if (!date) errors.push('date');
    if (!b.commodity || typeof b.commodity !== 'string' || b.commodity.length > 80) errors.push('item');
    if (!SOURCES[b.source]) errors.push('shop');
    if (!VARIETIES[b.variety]) errors.push('type');
    if (!UNITS.includes(b.packUnit)) errors.push('pack unit');
    if (!(qty > 0)) errors.push('pack size');
    if (!(price > 0)) errors.push('price');
    if (mrp != null && !(mrp > 0)) errors.push('MRP');
    if (vendorIn != null && !(Number.isInteger(vendorIn) && vendorIn >= 1 && vendorIn <= 99)) errors.push('vendor number');
    if (errors.length) return res.status(400).json({ error: `Please check: ${errors.join(', ')}` });

    const commodity = b.commodity.trim();
    let vendor = null;
    if (VENDOR_SOURCES.has(b.source)) {
      const sameGroup = old.date === date && old.commodity === commodity && old.source === b.source;
      vendor = vendorIn ?? (sameGroup && old.vendor ? old.vendor : await nextVendor(date, commodity, b.source));
    }
    await db.run(`UPDATE retail_prices SET date = ?, commodity = ?, source = ?, variety = ?, pack_qty = ?, pack_unit = ?,
        price = ?, mrp = ?, per_kg = ?, vendor = ?, updated_at = ? WHERE id = ?`,
    [date, commodity, b.source, b.variety, qty, b.packUnit, price, mrp, perKg(price, qty, b.packUnit), vendor, new Date().toISOString(), id]);
    await writeMirror();
    const row = shape(await db.get('SELECT * FROM retail_prices WHERE id = ?', [id]));
    row.mandi = (await mandiRates([[row.commodity, row.date]]))(row.commodity, row.date);
    res.json(row);
  });

  /**
   * Prices between two dates (newest first), optionally for one shop and/or one item,
   * each with the mandi rate of its day. Used by the Shop rates and Edit log pages.
   */
  app.get('/api/retail/list', async (req, res) => {
    const to = isDate(req.query.to) ? req.query.to : todayIST();
    const from = isDate(req.query.from) ? req.query.from : addDays(to, -30);
    const where = ['date >= ?', 'date <= ?'];
    const args = [from, to];
    if (SOURCES[req.query.source]) { where.push('source = ?'); args.push(req.query.source); }
    if (req.query.item) {
      const commodity = await findRetailItem(req.query.item);
      where.push('commodity = ?'); args.push(commodity ?? '\u0000none');
    }
    const LIMIT = 3000;
    const rows = await db.all(`SELECT * FROM retail_prices WHERE ${where.join(' AND ')}
      ORDER BY date DESC, commodity, source, vendor, variety, id LIMIT ${LIMIT + 1}`, args);
    const truncated = rows.length > LIMIT;
    const shown = rows.slice(0, LIMIT);
    const mandiRate = await mandiRates(shown.map((r) => [r.commodity, r.date]));
    const entries = shown.map((r) => Object.assign(shape(r), describe(r.commodity), { mandi: mandiRate(r.commodity, r.date) }));
    res.json({ from, to, today: todayIST(), truncated, sources: SOURCES, varieties: VARIETIES, entries });
  });

  // Everything as a spreadsheet file. The same text is kept in data/retail-prices.csv as a safety copy.
  // commodity + created_at + id are included so the log could be rebuilt from this file alone.
  async function buildCsv() {
    const rows = await db.all('SELECT * FROM retail_prices ORDER BY date DESC, commodity, source, vendor, variety, id');
    const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v);
    const mandiRate = await mandiRates(rows.map((r) => [r.commodity, r.date]));
    const lines = rows.map((r) => {
      const m = mandiRate(r.commodity, r.date);
      return [r.date, describe(r.commodity).en, SOURCES[r.source], r.vendor ? `Vendor ${r.vendor}` : '', VARIETIES[r.variety], r.pack_qty, r.pack_unit, r.price, r.mrp,
        r.per_kg, m?.perKg ?? '', m && r.per_kg ? round2(r.per_kg / m.perKg) : '', r.note,
        r.commodity, r.source, r.variety, r.created_at, r.updated_at, r.id].map(esc).join(',');
    });
    return ['date,item,shop,vendor,type,pack_qty,pack_unit,price_rs,mrp_rs,rs_per_kg,mandi_rs_per_kg,times_mandi,note,commodity,source_code,type_code,saved_at,edited_at,id',
      ...lines].join('\n') + '\n';
  }

  /** Rewrites data/retail-prices.csv (written to a temp file first, so a crash never leaves half a file). */
  async function writeMirror() {
    if (!mirror) return;
    try {
      const tmp = MIRROR_FILE + '.tmp';
      writeFileSync(tmp, await buildCsv());
      renameSync(tmp, MIRROR_FILE);
    } catch (err) {
      console.error('[retail] could not write the CSV safety copy:', err.message);
      return;
    }
    try {
      copyOffsite(MIRROR_FILE);
    } catch (err) {
      console.error('[retail] could not copy the CSV to BACKUP_COPY_DIR:', err.message);
    }
  }
  await writeMirror(); // on start-up too, so the copy always matches the database

  app.get('/api/retail.csv', async (req, res) => {
    res.attachment('retail-prices.csv').type('text/csv').send(await buildCsv());
  });
}
