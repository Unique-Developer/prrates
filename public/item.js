// Item page: /mandi/<item>/<market>
import { priceChart, deviationBars, monthLines } from '/charts.js';

const $ = (s) => document.querySelector(s);
const [, , itemSlug, marketSlug] = location.pathname.split('/');
const PAGE = 30;

const view = { unit: localStorage.unit || 'kg', days: 365, page: 0, highlight: null, d: null };

// ---------- formatting ----------
const conv = (perQtl) => (view.unit === 'kg' ? perQtl / 100 : perQtl);
const money = (v, axis = false) =>
  '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: view.unit === 'kg' && !axis ? 2 : 0 });
const price = (perQtl) => money(conv(perQtl));
const unit = () => (view.unit === 'kg' ? '/kg' : '/qtl');
const fmtDate = (iso, opts = {}) => iso
  ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...opts })
  : '—';
const fmtMonth = (ym) => new Date(ym + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const chg = (change, p) => {
  if (change == null) return '<span class="chg na">—</span>';
  if (change === 0) return '<span class="chg same">no change</span>';
  const up = change > 0;
  return `<span class="chg ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${price(Math.abs(change))} (${Math.abs(p)}%)</span>`;
};

// ---------- load ----------
async function init() {
  const res = await fetch(`/api/item?market=${encodeURIComponent(marketSlug)}&item=${encodeURIComponent(itemSlug)}`);
  if (res.status === 503 && !navigator.onLine) {
    $('#title').textContent = 'You are offline';
    $('#main').innerHTML = '<p class="panel">This item has not been opened on this device before, so its prices are not saved. <a href="/">Back to all rates</a></p>';
    return;
  }
  if (!res.ok) {
    $('#title').textContent = 'Item not found';
    $('#main').innerHTML = '<p class="panel">This item has no reports at this market. <a href="/">Back to all rates</a></p>';
    return;
  }
  view.d = await res.json();
  const d = view.d;
  document.title = `${d.en} price today at ${d.market} mandi – Surat Mandi Rates`;
  $('#crumbs').innerHTML = `<a href="/">Home</a> › <a href="/?market=${encodeURIComponent(d.market)}">${esc(d.market)}</a> › ${esc(d.en)}`;
  $('#title').textContent = `${d.en} price at ${d.market} mandi`;
  $('#subtitle').textContent = [d.gu, d.roman ? d.roman.split(',')[0] : '', d.commodity !== d.en ? `Agmarknet name: ${d.commodity}` : '']
    .filter(Boolean).join(' · ');
  $('#csv').href = `/api/item.csv?market=${encodeURIComponent(d.market)}&item=${encodeURIComponent(d.slug)}`;
  $('#related-title').textContent = `More prices at ${d.market}`;
  if (d.mode === 'demo') {
    $('#banner').hidden = false;
    $('#banner').innerHTML = '<b>Demo data.</b> These prices are made up. Add your data.gov.in API key to see real rates.';
  }
  const first = d.series[0].date, last = d.series.at(-1).date;
  Object.assign($('#pick'), { min: first, max: last, value: last });
  render();
  loadRetail().catch(() => { $('#retail-panel').hidden = true; });
}

// Retail prices logged on /retail for this item (always shown per kg)
async function loadRetail() {
  const res = await fetch(`/api/retail/item?item=${encodeURIComponent(view.d.slug)}`);
  const r = await res.json();
  if (!r.entries?.length) {
    $('#retail').innerHTML = '';
    $('#retail-note').innerHTML = `No retail prices logged for ${esc(view.d.en)} yet. <a href="/retail">Add Blinkit, Instamart or local shop prices</a> to see the markup over the mandi rate.`;
    return;
  }
  const rs = (v) => '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const pack = (e) => `${e.packQty} ${e.packUnit}`;
  $('#retail').innerHTML = `
    <thead><tr><th>Date</th><th>Shop</th><th>Type</th><th class="num">Pack</th><th class="num">Retail ₹/kg</th><th class="num">Mandi ₹/kg</th><th class="num">×</th></tr></thead>
    <tbody>${r.entries.slice(0, 40).map((e) => `
      <tr>
        <td>${fmtDate(e.date)}</td><td>${esc(e.sourceLabel)}${e.vendor ? ` · Vendor ${e.vendor}` : ''}</td><td>${esc(e.varietyLabel)}</td>
        <td class="num">${pack(e)} · ${rs(e.price)}</td>
        <td class="num"><b>${e.perKg ? rs(e.perKg) : '—'}</b></td>
        <td class="num">${e.mandi ? rs(e.mandi.perKg) : '—'}</td>
        <td class="num">${e.perKg && e.mandi ? `<b class="up">${(e.perKg / e.mandi.perKg).toFixed(1)}×</b>` : '—'}</td>
      </tr>`).join('')}
    </tbody>`;
  $('#retail-note').textContent = `× = retail price divided by the ${r.entries.find((e) => e.mandi)?.mandi.market ?? "Surat"} mandi modal rate on the same day (or its last report before).`
    + (r.entries.length > 40 ? ` Showing the latest 40 of ${r.entries.length}; download everything from the retail log page.` : '');
}

function render() {
  document.querySelectorAll('.unit button').forEach((b) => b.classList.toggle('on', b.dataset.unit === view.unit));
  renderHero(); renderFacts(); renderChart(); renderChanges(); renderKeyNumbers();
  renderYoy(); renderSeason(); renderVarieties(); renderMarkets(); renderHistory(); renderCalc(); renderRelated();
}

// ---------- sections ----------
function renderHero() {
  const { stats: s } = view.d;
  const p = s.changes[0];
  $('#hero').innerHTML = `
    <div class="hero-main">
      ${s.latest.date === todayIST() ? '<span class="badge-today">Today</span> ' : ''}
      <span class="muted">Modal price on ${fmtDate(s.latest.date, { weekday: 'short' })}</span>
      <b class="big">${price(s.latest.modal)}<small>${unit()}</small></b>
      <div>${p.date ? chg(p.change, p.pct) + ` <span class="muted small">vs ${fmtDate(p.date)}</span>` : '<span class="muted">first report</span>'}</div>
    </div>
    <div class="hero-side">
      <div><span class="muted">Min – Max</span><b>${price(s.latest.min)} – ${price(s.latest.max)}</b></div>
      <div><span class="muted">${view.unit === 'kg' ? 'Per quintal' : 'Per kg'}</span>
        <b>${view.unit === 'kg' ? '₹' + s.latest.modal.toLocaleString('en-IN') : '₹' + (s.latest.modal / 100).toFixed(2)}</b></div>
      <div><span class="muted">History since</span><b>${fmtDate(s.allTime.since)}</b></div>
    </div>`;
}

function renderFacts() {
  const { stats: s, en, market } = view.d;
  const f = [];
  const prev = s.changes[0];
  if (prev.date) f.push(`Today's modal price is <b>${price(s.latest.modal)}${unit()}</b>, ${prev.change === 0 ? 'the same as' : prev.change > 0 ? `<b class="up">up ${Math.abs(prev.pct)}%</b> from` : `<b class="down">down ${Math.abs(prev.pct)}%</b> from`} ${price(prev.modal)} on ${fmtDate(prev.date)}.`);
  const r = s.range30;
  f.push(`In the last 30 days it traded between <b>${price(r.low.modal)}</b> (${fmtDate(r.low.date)}) and <b>${price(r.high.modal)}</b> (${fmtDate(r.high.date)}), median ${price(r.median)} over ${r.reports} reports.`);
  const y = s.changes.find((c) => c.label === '1 year ago');
  if (y?.date) f.push(`A year ago (${fmtDate(y.date)}) it was ${price(y.modal)}: now ${y.change >= 0 ? 'higher' : 'lower'} by <b>${Math.abs(y.pct)}%</b>.`);
  if (s.seasonal) {
    const valid = s.seasonal.filter((m) => m.pct != null);
    const cheap = valid.reduce((a, b) => (b.pct < a.pct ? b : a));
    const dear = valid.reduce((a, b) => (b.pct > a.pct ? b : a));
    f.push(`${esc(en)} at ${esc(market)} is usually cheapest in <b>${cheap.month}</b> (${cheap.pct}%) and dearest in <b>${dear.month}</b> (+${dear.pct}%), based on ${s.seasonalYears.length} full years.`);
  }
  f.push(`It was reported on <b>${s.reportDays13w}</b> days in the last 13 weeks.`);
  $('#facts').innerHTML = f.map((x) => `<li>${x}</li>`).join('');
}

function renderChart() {
  // likely typing mistakes are left out; a day with only a mistyped min/max keeps its modal price
  const series = view.d.series
    .filter((p) => !p.suspect || p.badRange)
    .map((p) => (p.badRange ? { ...p, min: p.modal, max: p.modal } : p));
  const last = series.at(-1).date;
  let pts = series;
  if (view.days) {
    const from = new Date(last); from.setDate(from.getDate() - view.days);
    const iso = from.toISOString().slice(0, 10);
    pts = series.filter((p) => p.date > iso);
  }
  const skipped = view.d.stats.suspectDays;
  let note = `${pts.length} daily reports. Line = modal price, shaded band = min–max range. Hover for details.` +
    (skipped ? ` ${skipped} day(s) with likely typing mistakes in the government data are left out (marked ⚠ in the table below).` : '');
  if (pts.length > 400) {
    // Too many days to see clearly: show one point per month instead
    const m = new Map();
    for (const p of pts) {
      const k = p.date.slice(0, 7);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    }
    pts = [...m.entries()].map(([k, ps]) => ({
      date: k + '-15',
      modal: Math.round(ps.reduce((a, p) => a + p.modal, 0) / ps.length),
      min: Math.round(ps.reduce((a, p) => a + p.min, 0) / ps.length),
      max: Math.round(ps.reduce((a, p) => a + p.max, 0) / ps.length),
    }));
    note = `Monthly averages (${pts.length} months). Line = modal price, band = average min–max.`;
  }
  priceChart($('#chart'), pts, { conv, money, unit: unit() });
  $('#chart-note').textContent = note;
}

function renderChanges() {
  const { stats: s } = view.d;
  $('#changes').innerHTML = `<tr><th>Since</th><th>Date</th><th class="num">Price then</th><th class="num">Change</th></tr>` +
    s.changes.map((c) => `<tr><td>${c.label}</td><td>${fmtDate(c.date)}</td>
      <td class="num">${c.date ? price(c.modal) : '—'}</td><td class="num">${c.date ? chg(c.change, c.pct) : '<span class="muted">no report</span>'}</td></tr>`).join('');
}

function renderKeyNumbers() {
  const { stats: s } = view.d;
  const kv = [
    ['This week average', s.week.avg != null ? `${price(s.week.avg)} <small>(${s.week.days} days)</small>` : '—'],
    ['Last week average', s.week.prevAvg != null ? price(s.week.prevAvg) : '—'],
    ['Same week last year', s.week.lastYearAvg != null ? price(s.week.lastYearAvg) : '—'],
    ['30-day median', price(s.range30.median)],
    ['12-month cheapest month', s.last12Months.low ? `${price(s.last12Months.low.modal)} <small>${fmtMonth(s.last12Months.low.month)}</small>` : '—'],
    ['12-month dearest month', s.last12Months.high ? `${price(s.last12Months.high.modal)} <small>${fmtMonth(s.last12Months.high.month)}</small>` : '—'],
    ['Record low (daily)', `${price(s.allTime.low.modal)} <small>${fmtDate(s.allTime.low.date)}</small>`],
    ['Record high (daily)', `${price(s.allTime.high.modal)} <small>${fmtDate(s.allTime.high.date)}</small>`],
    ['Reports stored', s.allTime.reports.toLocaleString('en-IN')],
  ];
  $('#keynums').innerHTML = kv.map(([k, v]) => `<div><span class="muted">${k}</span><b>${v}</b></div>`).join('');
}

function renderYoy() {
  monthLines($('#yoy'), view.d.stats.yoy, { conv, money, unit: unit() });
}

function renderSeason() {
  const { stats: s } = view.d;
  if (!s.seasonal) { $('#season-panel').hidden = true; return; }
  deviationBars($('#season'), s.seasonal);
  const yrs = s.seasonalYears;
  $('#season-note').textContent = `Each bar shows how that month's average compares with the year's average (${yrs[0]}–${yrs.at(-1)}, ${yrs.length} full years). Red = dearer, green = cheaper.`;
}

function renderVarieties() {
  const v = view.d.varieties;
  $('#varieties').innerHTML = `<tr><th>Variety</th><th>Grade</th><th class="num">Min</th><th class="num">Max</th><th class="num">Modal</th></tr>` +
    v.map((r) => `<tr><td>${esc(r.variety || '—')}</td><td>${esc(r.grade || '—')}</td><td class="num">${price(r.min)}</td>
      <td class="num">${price(r.max)}</td><td class="num"><b>${price(r.modal)}</b></td></tr>`).join('');
}

function renderMarkets() {
  const m = view.d.otherMarkets;
  $('#markets').innerHTML = m.length <= 1
    ? '<tr><td class="muted">No other Surat district market reported this item in the last 30 days.</td></tr>'
    : `<tr><th>Market</th><th>Date</th><th class="num">Modal</th></tr>` +
      m.map((r) => `<tr class="${r.here ? 'here' : ''}"><td>${r.here ? `<b>${esc(r.market)}</b> (this page)` : `<a href="/mandi/${view.d.slug}/${r.slug}">${esc(r.market)}</a>`}</td>
        <td>${fmtDate(r.date)}</td><td class="num">${price(r.modal)}</td></tr>`).join('');
}

function renderHistory() {
  const rows = [...view.d.series].reverse();
  const pages = Math.ceil(rows.length / PAGE);
  view.page = Math.min(view.page, pages - 1);
  const slice = rows.slice(view.page * PAGE, (view.page + 1) * PAGE);
  $('#history').innerHTML = `<tr><th>Date</th><th class="num">Min</th><th class="num">Max</th><th class="num">Modal</th><th class="num">Change</th></tr>` +
    slice.map((p) => {
      const i = rows.indexOf(p);
      const older = rows[i + 1];
      const c = older ? p.modal - older.modal : null;
      const warn = p.suspect ? ` <span class="warn" title="Possible typing mistake in the government data: ${esc(p.suspect)}">⚠</span>` : '';
      return `<tr class="${p.date === view.highlight ? 'hl' : ''}" id="d-${p.date}"><td>${fmtDate(p.date, { weekday: 'short' })}${warn}</td>
        <td class="num">${price(p.min)}</td><td class="num">${price(p.max)}</td><td class="num"><b>${price(p.modal)}</b></td>
        <td class="num">${older ? chg(c, older.modal ? +((c / older.modal) * 100).toFixed(1) : 0) : ''}</td></tr>`;
    }).join('');
  $('#pager').innerHTML = `
    <button ${view.page === 0 ? 'disabled' : ''} data-p="0">« Newest</button>
    <button ${view.page === 0 ? 'disabled' : ''} data-p="${view.page - 1}">‹ Newer</button>
    <span class="muted small">Page ${view.page + 1} of ${pages} · ${rows.length.toLocaleString('en-IN')} reports</span>
    <button ${view.page >= pages - 1 ? 'disabled' : ''} data-p="${view.page + 1}">Older ›</button>
    <button ${view.page >= pages - 1 ? 'disabled' : ''} data-p="${pages - 1}">Oldest »</button>`;
}

function pickDate(iso) {
  const rows = [...view.d.series].reverse();
  const idx = rows.findIndex((p) => p.date <= iso); // exact day, or the closest earlier report
  const out = $('#pick-result');
  out.hidden = false;
  if (idx < 0) { out.innerHTML = `No report on or before ${fmtDate(iso)}.`; return; }
  const p = rows[idx];
  out.innerHTML = p.date === iso
    ? `On <b>${fmtDate(iso, { weekday: 'long' })}</b>: modal <b>${price(p.modal)}${unit()}</b> (min ${price(p.min)}, max ${price(p.max)}).`
    : `No report on ${fmtDate(iso)} (mandi closed or not reported). Closest earlier report: <b>${fmtDate(p.date, { weekday: 'short' })}</b>, modal <b>${price(p.modal)}${unit()}</b>.`;
  view.highlight = p.date;
  view.page = Math.floor(idx / PAGE);
  renderHistory();
  document.getElementById('d-' + p.date)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function renderCalc() {
  const kg = Math.max(0, Number($('#qty').value) || 0);
  const l = view.d.stats.latest;
  const rs = (perQtl) => '₹' + Math.round((perQtl / 100) * kg).toLocaleString('en-IN');
  $('#calc-out').innerHTML = `<div><span class="muted">At modal</span><b>${rs(l.modal)}</b></div>
    <div><span class="muted">At min</span><b>${rs(l.min)}</b></div><div><span class="muted">At max</span><b>${rs(l.max)}</b></div>`;
}

function renderRelated() {
  const { related, marketSlug: ms } = view.d;
  $('#related').innerHTML = related.map((r) => `<a href="/mandi/${r.slug}/${ms}" title="${esc(r.roman ?? '')}">${esc(r.en)}${r.gu ? ` <small>${esc(r.gu)}</small>` : ''}</a>`).join('');
}

// ---------- events ----------
document.querySelectorAll('.unit button').forEach((b) => b.addEventListener('click', () => {
  view.unit = localStorage.unit = b.dataset.unit;
  render();
}));
$('#ranges').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  view.days = Number(b.dataset.days);
  document.querySelectorAll('#ranges button').forEach((x) => x.classList.toggle('on', x === b));
  renderChart();
});
$('#pager').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-p]');
  if (!b) return;
  view.page = Number(b.dataset.p);
  renderHistory();
});
$('#pick').addEventListener('change', (e) => e.target.value && pickDate(e.target.value));
$('#qty').addEventListener('input', renderCalc);

init().catch((err) => {
  $('#banner').hidden = false;
  $('#banner').classList.add('err');
  $('#banner').textContent = 'Error: ' + err.message;
});
