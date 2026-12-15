// Talks to the Government of India open data API (data.gov.in). Two Agmarknet datasets:
//
//  CURRENT  "Current Daily Price of Various Commodities from Various Markets (Mandi)"
//           only the latest day(s), updated through the day -> used for today's rates
//  HISTORY  "Variety-wise Daily Market Prices Data of Commodity"
//           every day since 2014, updated nightly -> used to import the past and fill gaps
//
// Both return prices in Rs per quintal (100 kg) and dates as dd/mm/yyyy.

import { canonicalName, cleanVariety } from './names.js';

export const DATASETS = {
  current: { id: '9ef84268-d588-465a-a308-a864a43d0070', state: 'state.keyword', district: 'district', date: 'arrival_date' },
  history: { id: '35985678-0d79-46b4-9ed6-6f13308a1d24', state: 'State', district: 'District', date: 'Arrival_Date' },
};

/**
 * Fetch one page. Returns { total, rows } with rows already cleaned up.
 * extra: { date: 'YYYY-MM-DD', sort: 'asc' | 'desc' }
 */
export async function fetchPage({ apiKey, dataset, state, district, offset = 0, limit = 1000, date, sort }) {
  const ds = DATASETS[dataset];
  const url = new URL(`https://api.data.gov.in/resource/${ds.id}`);
  url.searchParams.set('api-key', apiKey);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set(`filters[${ds.state}]`, state);
  url.searchParams.set(`filters[${ds.district}]`, district);
  if (date) url.searchParams.set(`filters[${ds.date}]`, toApiDate(date));
  if (sort) url.searchParams.set(`sort[${ds.date}]`, sort);

  const res = await fetchWithRetry(url);
  const body = await res.json();
  if (!Array.isArray(body.records)) {
    throw new Error(`Unexpected API response: ${JSON.stringify(body).slice(0, 200)}`);
  }
  return { total: Number(body.total ?? 0), rows: body.records.map(normalizeRecord), raw: body.records };
}

/** Fetch every page for a filter (used for today's rates and for single days). */
export async function fetchAll(opts) {
  const rows = [];
  const raw = [];
  let offset = 0;
  while (true) {
    const page = await fetchPage({ ...opts, offset, limit: 1000 });
    rows.push(...page.rows);
    raw.push(...page.raw);
    offset += page.rows.length;
    if (page.rows.length === 0 || offset >= page.total) break;
  }
  return { rows, raw };
}

async function fetchWithRetry(url, attempts = 4) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) return res;
      const text = await res.text();
      lastError = new Error(`data.gov.in answered ${res.status}: ${text.slice(0, 150)}`);
      if (res.status === 401 || res.status === 403) break; // bad key: retrying will not help
    } catch (err) {
      lastError = new Error(`network error: ${err.message}`);
    }
    await sleep(3000 * 2 ** i); // 3s, 6s, 12s...
  }
  throw lastError;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const toApiDate = (iso) => iso.split('-').reverse().join('/');

// The two datasets use different field-name casing; accept both.
function pick(r, name) {
  return r[name] ?? r[name.toLowerCase()] ?? r[name[0].toUpperCase() + name.slice(1)];
}

/** "Surat APMC" -> "Surat", "KUKARMUNDA APMC" -> "Kukarmunda" (older data has no "APMC") */
export function cleanMarket(name) {
  let m = String(name ?? '').replace(/\s*APMC\s*$/i, '').trim();
  if (m === m.toUpperCase()) m = m.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return m;
}

function normalizeRecord(r) {
  const [d, m, y] = String(pick(r, 'Arrival_Date') ?? '').split('/');
  const rawCommodity = String(pick(r, 'Commodity') ?? '').trim();
  return {
    market: cleanMarket(pick(r, 'Market')),
    commodity: canonicalName(rawCommodity),
    variety: cleanVariety(rawCommodity, pick(r, 'Variety') ?? ''),
    grade: String(pick(r, 'Grade') ?? '').trim(),
    date: y && m && d ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : null,
    min: Math.round(Number(pick(r, 'Min_Price'))) || 0,
    max: Math.round(Number(pick(r, 'Max_Price'))) || 0,
    modal: Math.round(Number(pick(r, 'Modal_Price'))) || 0,
  };
}
