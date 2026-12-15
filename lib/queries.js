// Read queries used by the website. Each one goes through an index, so it looks at a few hundred rows
// at most instead of the whole prices table (Turso's free plan counts every row looked at).
// Answers are cached until the data changes (db.memo).
//
// "Skip scan": SELECT DISTINCT over a big table reads every row. Instead, the recursive queries below
// jump from one market (or item) to the next through the index: one row per distinct value.

const MARKETS_CTE = `
  m(x) AS (
    SELECT (SELECT MIN(market) FROM prices)
    UNION ALL
    SELECT (SELECT MIN(market) FROM prices WHERE market > m.x) FROM m WHERE m.x IS NOT NULL)`;

const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Every market, with its first and latest report date and how many items it reported on its latest day. */
export const marketSummary = (db) => db.memo('markets', () => db.all(`
  WITH RECURSIVE ${MARKETS_CTE},
  l AS (SELECT x AS market,
          (SELECT MIN(date) FROM prices WHERE market = x) AS first,
          (SELECT MAX(date) FROM prices WHERE market = x) AS latest
        FROM m WHERE x IS NOT NULL)
  SELECT market, first, latest, (SELECT COUNT(*) FROM prices WHERE market = l.market AND date = l.latest) AS items FROM l`));

/** First and last date overall, and the number of saved prices (counted at most once a day: it reads every row). */
export async function totals(db) {
  const markets = await marketSummary(db);
  const rows = await db.memo('count', async () => (await db.get('SELECT COUNT(*) n FROM prices')).n, { maxAgeMs: 24 * 3600_000, followChanges: false });
  return {
    rows,
    first: markets.reduce((m, r) => (!m || r.first < m ? r.first : m), null),
    last: markets.reduce((m, r) => (!m || r.latest > m ? r.latest : m), null),
  };
}

/** Items of one market with the date each was last reported. */
export const marketItems = (db, market) => db.memo(`items:${market}`, () => db.all(`
  WITH RECURSIVE c(x) AS (
    SELECT (SELECT MIN(commodity) FROM prices WHERE market = ?1)
    UNION ALL
    SELECT (SELECT MIN(commodity) FROM prices WHERE market = ?1 AND commodity > c.x) FROM c WHERE c.x IS NOT NULL)
  SELECT x AS commodity, (SELECT MAX(date) FROM prices WHERE market = ?1 AND commodity = x) AS latest
  FROM c WHERE x IS NOT NULL`, [market]));

/** First and last report date of one market. */
export async function marketRange(db, market) {
  const m = (await marketSummary(db)).find((r) => r.market === market);
  return { first: m?.first ?? null, last: m?.latest ?? null };
}

/**
 * All rates of one market on one day, each with its previous report in the 30 days before
 * (same variety if it traded, otherwise the average of all its varieties that day).
 */
export const ratesOfDay = (db, market, date) => db.memo(`rates:${market}:${date}`, () => db.all(`
  WITH t AS (
    SELECT p.*, (SELECT MAX(date) FROM prices WHERE market = p.market AND commodity = p.commodity AND date < ?2 AND date >= ?3) AS prev_date
    FROM prices p WHERE p.market = ?1 AND p.date = ?2)
  SELECT t.*, COALESCE(
      (SELECT modal FROM prices WHERE date = t.prev_date AND market = t.market AND commodity = t.commodity AND variety = t.variety AND grade = t.grade),
      (SELECT ROUND(AVG(modal)) FROM prices WHERE market = t.market AND commodity = t.commodity AND date = t.prev_date)) AS prev_modal
  FROM t`, [market, date, addDays(date, -30)]));

/** The same item at every market: its latest report there, if on or after `since`. */
export const itemAtMarkets = (db, commodity, since) => db.memo(`other:${commodity}:${since}`, () => db.all(`
  WITH RECURSIVE ${MARKETS_CTE},
  l AS (SELECT x AS market, (SELECT MAX(date) FROM prices WHERE market = x AND commodity = ?1) AS d FROM m WHERE x IS NOT NULL)
  SELECT p.market, p.date, ROUND(AVG(p.modal)) modal, MIN(p.min) min, MAX(p.max) max
  FROM l JOIN prices p ON p.market = l.market AND p.commodity = ?1 AND p.date = l.d
  WHERE l.d >= ?2 GROUP BY p.market ORDER BY modal`, [commodity, since]));

/** Every report of one item at one market, oldest first. */
export const itemHistory = (db, market, commodity) => db.memo(`history:${market}:${commodity}`, () =>
  db.all('SELECT date, variety, grade, min, max, modal FROM prices WHERE market = ? AND commodity = ? ORDER BY date', [market, commodity]));

/**
 * Mandi rate of many (item, date) pairs at one market in one query: the average modal price of the item's
 * last report up to 7 days before each date. Returns a Map "commodity|date" -> { date, modal, min, max } or null.
 */
export async function mandiRatesOn(db, market, pairs) {
  const out = new Map();
  const todo = [...new Map(pairs.map(([c, d]) => [`${c}|${d}`, [c, d]])).values()];
  for (let i = 0; i < todo.length; i += 300) {
    const chunk = todo.slice(i, i + 300);
    const values = chunk.map((_, j) => `(?${j * 2 + 2}, ?${j * 2 + 3})`).join(', ');
    const rows = await db.all(`
      WITH q(commodity, day) AS (VALUES ${values}),
      d AS (SELECT q.commodity, q.day,
              (SELECT MAX(date) FROM prices WHERE market = ?1 AND commodity = q.commodity AND date <= q.day AND date >= date(q.day, '-7 days')) AS md
            FROM q)
      SELECT d.commodity, d.day, d.md, ROUND(AVG(p.modal)) modal, MIN(p.min) min, MAX(p.max) max
      FROM d LEFT JOIN prices p ON p.market = ?1 AND p.commodity = d.commodity AND p.date = d.md
      GROUP BY d.commodity, d.day`, [market, ...chunk.flat()]);
    for (const r of rows) out.set(`${r.commodity}|${r.day}`, r.md ? { date: r.md, modal: r.modal, min: r.min, max: r.max } : null);
  }
  return out;
}
