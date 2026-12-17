// Shop rates: logged retail prices day by day, with period averages and the mandi rate
import { $, esc, rs, fmtDate, packText, times, showError, setupFilters, loadList } from '/retail-common.js';

const SHOP_ORDER = ['blinkit', 'instamart', 'local', 'local_organic'];
const TYPE_ORDER = ['regular', 'hybrid', 'organic', 'hybrid_organic'];
let ready = false;
let current = null;

async function refresh(f) {
  current = f;
  try {
    const d = await loadList(f);
    if (current !== f) return; // a newer filter change is already loading
    showError('');
    const nDays = new Set(d.entries.map((e) => e.date)).size;
    $('#f-count').textContent = `${d.entries.length}${d.truncated ? '+' : ''} prices on ${nDays} ${nDays === 1 ? 'day' : 'days'}, ${fmtDate(d.from)} to ${fmtDate(d.to)}`
      + (d.truncated ? ' (showing the newest 3,000; narrow the dates to see the rest)' : '');
    $('#empty').hidden = d.entries.length > 0;
    $('#avg-panel').hidden = d.entries.length === 0;
    $('#diff-panel').hidden = d.entries.length === 0;
    renderAverages(d);
    $('#diff').innerHTML = diffTable(d.entries, d.sources);
    renderDays(d);
  } catch (err) {
    showError(err.message);
  }
}

// ---------- averages: one row per item + type, one column per shop ----------
function renderAverages(d) {
  const shops = SHOP_ORDER.filter((s) => d.entries.some((e) => e.source === s));
  const groups = new Map();
  for (const e of d.entries) {
    const k = `${e.en}|${e.variety}`;
    if (!groups.has(k)) groups.set(k, { en: e.en, gu: e.gu, slug: e.slug, variety: e.variety, varietyLabel: e.varietyLabel, byShop: {}, mandi: [] });
    const g = groups.get(k);
    (g.byShop[e.source] ??= []).push(e);
    if (e.mandi) g.mandi.push(e.mandi.perKg);
  }
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const rows = [...groups.values()].sort((a, b) => a.en.localeCompare(b.en) || TYPE_ORDER.indexOf(a.variety) - TYPE_ORDER.indexOf(b.variety));
  $('#avg').innerHTML = `
    <thead><tr><th>Item</th><th>Type</th><th class="num">Mandi avg</th>${shops.map((s) => `<th class="num">${esc(d.sources[s])}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((g) => {
      const mandi = g.mandi.length ? avg(g.mandi) : null;
      return `<tr>
        <td><b>${esc(g.en)}</b></td><td>${esc(g.varietyLabel)}</td>
        <td class="num">${mandi ? rs(mandi.toFixed(2)) : '—'}</td>
        ${shops.map((s) => {
          const list = g.byShop[s];
          if (!list) return '<td class="num muted">—</td>';
          const kg = list.filter((e) => e.perKg).map((e) => e.perKg);
          const main = kg.length ? `${rs(avg(kg).toFixed(2))}/kg` : `${rs(avg(list.map((e) => e.price)).toFixed(2))} / pack`;
          const x = kg.length && mandi ? ` <span class="times">${(avg(kg) / mandi).toFixed(1)}×</span>` : '';
          return `<td class="num"><b>${main}</b>${x}<small class="muted">${list.length} ${list.length === 1 ? 'price' : 'prices'}</small></td>`;
        }).join('')}
      </tr>`;
    }).join('')}</tbody>`;
}

// ---------- shop vs mandi: only items with both a ₹/kg shop price and a mandi rate that day ----------
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const signed = (v) => `${v >= 0 ? '+' : '−'}${rs(Math.abs(v).toFixed(2))}`;

function diffStats(entries) {
  const byShop = new Map();
  for (const e of entries) {
    if (!e.perKg || !e.mandi?.perKg) continue; // not comparable: pack price only, or no mandi rate that day
    const shop = byShop.get(e.source) ?? byShop.set(e.source, new Map()).get(e.source);
    const k = `${e.en}|${e.variety}`;
    const it = shop.get(k) ?? shop.set(k, { en: e.en, varietyLabel: e.varietyLabel, shop: [], mandi: [] }).get(k);
    it.shop.push(e.perKg);
    it.mandi.push(e.mandi.perKg);
  }
  // Per shop: average each matched item first, then average those item averages
  return SHOP_ORDER.filter((s) => byShop.has(s)).map((source) => {
    const items = [...byShop.get(source).values()].map((it) => ({ ...it, shopAvg: mean(it.shop), mandiAvg: mean(it.mandi) }));
    return { source, items, shopAvg: mean(items.map((i) => i.shopAvg)), mandiAvg: mean(items.map((i) => i.mandiAvg)) };
  });
}

function diffTable(entries, sources) {
  const rows = diffStats(entries);
  if (!rows.length) return '<p class="muted small">No matched items: none of these prices have both a ₹/kg rate and a mandi rate on the same day.</p>';
  const line = (label, n, title, shopAvg, mandiAvg, cls = '') => {
    const diff = shopAvg - mandiAvg;
    return `<tr class="${cls}">
      <td><b>${esc(label)}</b></td>
      <td class="num" title="${esc(title)}">${n}</td>
      <td class="num">${rs(shopAvg.toFixed(2))}</td>
      <td class="num">${rs(mandiAvg.toFixed(2))}</td>
      <td class="num"><b class="${diff >= 0 ? 'up' : 'down'}">${signed(diff)}</b></td>
      <td class="num">${(diff / mandiAvg * 100).toFixed(0)}% <span class="times">${(shopAvg / mandiAvg).toFixed(1)}×</span></td>
    </tr>`;
  };
  const body = rows.map((r) => line(sources[r.source] ?? r.source, r.items.length,
    r.items.map((i) => `${i.en} (${i.varietyLabel})`).join(', '), r.shopAvg, r.mandiAvg)).join('');
  const total = rows.length > 1
    ? line('All shops (avg of averages)', rows.reduce((n, r) => n + r.items.length, 0), 'Average of the shop rows above',
      mean(rows.map((r) => r.shopAvg)), mean(rows.map((r) => r.mandiAvg)), 'total')
    : '';
  return `<div class="table-scroll diff-wrap"><table class="mini diff">
    <thead><tr><th>Shop</th><th class="num">Matched items</th><th class="num">Avg shop ₹/kg</th><th class="num">Avg mandi ₹/kg</th><th class="num">Difference</th><th class="num">Markup</th></tr></thead>
    <tbody>${body}${total}</tbody>
  </table></div>`;
}

// ---------- one section per day ----------
function renderDays(d) {
  const byDate = new Map();
  for (const e of d.entries) (byDate.get(e.date) ?? byDate.set(e.date, []).get(e.date)).push(e);
  const sortKey = (e) => [e.en, SHOP_ORDER.indexOf(e.source), e.vendor ?? 0, TYPE_ORDER.indexOf(e.variety), e.perKg ?? 1e9];
  const cmp = (a, b) => {
    const x = sortKey(a), y = sortKey(b);
    for (let i = 0; i < x.length; i++) {
      if (x[i] < y[i]) return -1;
      if (x[i] > y[i]) return 1;
    }
    return 0;
  };
  $('#days').innerHTML = [...byDate.entries()].map(([date, list]) => {
    list.sort(cmp);
    let lastItem = '';
    return `<section class="panel">
      <div class="panel-head"><h2>${fmtDate(date, { weekday: 'short' })}</h2><span class="muted small">${list.length} ${list.length === 1 ? 'price' : 'prices'}</span></div>
      ${diffTable(list, d.sources)}
      <div class="table-scroll"><table class="mini rates-day">
        <thead><tr><th>Item</th><th>Shop</th><th>Type</th><th class="num">Pack</th><th class="num">₹/kg</th><th class="num">Mandi</th><th class="num">×</th></tr></thead>
        <tbody>${list.map((e) => {
          const first = e.en !== lastItem;
          lastItem = e.en;
          const x = times(e);
          return `<tr class="${first ? 'first' : ''}">
            <td>${first ? `<a href="/mandi/${e.slug}/${e.mandi?.marketSlug ?? 'surat'}"><b>${esc(e.en)}</b></a>` : ''}</td>
            <td>${esc(e.sourceLabel)}${e.vendor ? ` <span class="muted">· V${e.vendor}</span>` : ''}</td>
            <td>${esc(e.varietyLabel)}</td>
            <td class="num">${packText(e.packQty, e.packUnit)} · ${rs(e.price)}${e.mrp ? ` <s class="muted">${rs(e.mrp)}</s>` : ''}</td>
            <td class="num"><b>${e.perKg ? rs(e.perKg) : '—'}</b></td>
            <td class="num">${first && e.mandi ? rs(e.mandi.perKg) : ''}</td>
            <td class="num">${x ? `<span class="times">${x.toFixed(1)}×</span>` : '—'}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>`;
  }).join('');
}

(async () => {
  try {
    await setupFilters({ defaultDays: 30, shopChips: true, onChange: (f) => { if (ready) refresh(f); else current = f; } });
    ready = true;
    refresh(current);
  } catch {
    showError('Could not reach the app server. Is it running?');
  }
})();
