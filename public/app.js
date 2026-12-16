// Surat Mandi Rates — home page. Talks only to our own server (/api/...).

const $ = (sel) => document.querySelector(sel);
const ui = {
  market: $('#market'), date: $('#date'), search: $('#search'),
  tbody: $('#rates tbody'), empty: $('#empty'), summary: $('#summary'),
  banner: $('#banner'), updated: $('#updated'), sync: $('#sync'),
};

const params = new URLSearchParams(location.search);
const view = { unit: localStorage.unit || 'kg', cat: 'all', q: '', sort: 'en', dir: 1, data: null };

const fmtDate = (iso, opts = {}) =>
  iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...opts }) : '';
const money = (perQtl) => {
  const v = view.unit === 'kg' ? perQtl / 100 : perQtl;
  return '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: view.unit === 'kg' ? 2 : 0 });
};
const unitLabel = () => (view.unit === 'kg' ? '/kg' : '/qtl');
/**
 * Makes spelling variants look the same, so "beet" finds "bit", "bheenda" finds "bhinda",
 * "tamatar" finds "tameta"'s spelling list, "kothamir" finds "kothmir".
 */
function fold(s) {
  return String(s).toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ee|ie|ea|y(?=[^aeiou]|$)/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/q|ck/g, 'k').replace(/ph/g, 'f')
    .replace(/([kgcjtdpbs])h/g, '$1')    // bh->b, dh->d, sh->s, chh->c …
    .replace(/(.)\1+/g, '$1')            // double letters: kakkdi -> kakdi
    .replace(/(?<=[^aeiou])a(?=[^aeiou])/g, '') // drop short "a" between consonants: kothamir -> kothmir
    .replace(/a$/, '');                  // final "a": bhinda ~ bhind
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function api(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return res.json();
}

// ---------- load ----------

async function init() {
  document.querySelectorAll('.unit button').forEach((b) => b.classList.toggle('on', b.dataset.unit === view.unit));
  let status;
  try {
    const res = await fetch('/api/status');
    if (!res.ok) throw new Error(`/api/status → ${res.status}`);
    status = await res.json();
    status.offline = view.offline = res.headers.get('X-Offline-Copy') === '1';
  } catch {
    showBanner('<b>Could not reach the app server.</b> Is it running? Start it with <code>npm start</code>, then refresh.', true);
    return;
  }
  if (!status.sync || !status.totals) {
    showBanner('<b>The server is running an older version of the app.</b> Stop it (Ctrl+C in its terminal) and start it again with <code>npm start</code>.', true);
    return;
  }

  if (status.offline) {
    showBanner('<b>Could not reach the app server.</b> You are offline or it is stopped, so these are the last saved rates. Refresh once it is back.', true);
  } else if (status.mode === 'demo') {
    showBanner('<b>Demo data.</b> These prices are made up so you can see the design. Add your free data.gov.in API key to <code>.env</code> to show real Surat rates (see README).');
  } else if (status.sync.lastError && (!status.sync.lastSuccess || status.sync.lastError.at > status.sync.lastSuccess)) {
    const why = status.sync.lastError.message ? ` (${esc(status.sync.lastError.message)})` : '';
    showBanner(`<b>Could not reach data.gov.in on the last try</b>${why}. Showing saved rates; the app will try again automatically.`, true);
  }
  showSync(status);

  ui.market.innerHTML = status.markets
    .map((m) => `<option value="${esc(m.market)}">${esc(m.market)} (${m.items})</option>`)
    .join('');
  if (!status.markets.length) {
    ui.empty.hidden = false;
    ui.empty.textContent = 'No rates saved yet. The server is downloading them, refresh in a minute.';
    return;
  }
  if (params.get('market')) ui.market.value = params.get('market');
  await loadRates(params.get('date') || '');
}

function showSync(status) {
  const b = status.sync.backfill;
  const t = status.totals;
  if (status.mode === 'live' && !b.done) {
    ui.sync.hidden = false;
    ui.sync.innerHTML = b.total
      ? `Importing past prices from the government archive: <b>${Math.round((b.offset / b.total) * 100)}%</b>
        (${b.offset.toLocaleString('en-IN')} of ${b.total.toLocaleString('en-IN')} rows). Charts get richer as it runs.`
      : `Importing past prices from the government archive… (${b.offset.toLocaleString('en-IN')} rows so far)`;
    setTimeout(async () => showSync(await api('/api/status')), 15_000);
  } else if (t.rows) {
    ui.sync.hidden = false;
    ui.sync.innerHTML = `${t.rows.toLocaleString('en-IN')} prices stored, from ${fmtDate(t.first)} to ${fmtDate(t.last)}.`;
  }
}

async function loadRates(date = '') {
  const q = new URLSearchParams({ market: ui.market.value });
  if (date) q.set('date', date);
  view.data = await api('/api/rates?' + q);
  const d = view.data;

  const pickedPast = date && date !== d.today;
  view.followToday = !pickedPast;
  Object.assign(ui.date, { min: d.firstDate, max: d.today > d.lastDate ? d.today : d.lastDate, value: d.date });
  ui.updated.innerHTML = d.isToday
    ? `<span class="today-pill">● Today · ${fmtDate(d.date, { weekday: 'short' })}</span>`
    : d.date ? `<span class="today-pill past">Rates for ${fmtDate(d.date, { weekday: 'short' })}</span>` : '';

  // Explain when the day shown is not the day asked for
  let note = '';
  if (!pickedPast && !d.isToday) {
    note = `Today's rates (${fmtDate(d.today, { weekday: 'short' })}) from ${esc(d.market)} are not published yet: mandis report through the day, and there is no report on Sundays and holidays. Showing the latest available day, <b>${fmtDate(d.date, { weekday: 'short' })}</b>. This page updates by itself.`;
  } else if (pickedPast && d.date !== date) {
    note = `No report from ${esc(d.market)} on ${fmtDate(date)} (holiday or not reported). Showing the closest earlier day, <b>${fmtDate(d.date)}</b>.`;
  }
  if (note) { showBanner(note); ui.banner.dataset.kind = 'date'; }
  else if (ui.banner.dataset.kind === 'date') { ui.banner.hidden = true; ui.banner.dataset.kind = ''; }

  // Only a past date the user picked goes into the link; the plain link always means "today"
  const url = new URL(location);
  url.searchParams.set('market', d.market);
  if (pickedPast) url.searchParams.set('date', date); else url.searchParams.delete('date');
  history.replaceState(null, '', url);
  render();
}

// While showing today, check for newly published rates every 10 minutes
setInterval(() => { if (view.followToday && view.data && !document.hidden) loadRates(); }, 10 * 60_000);

function showBanner(html, isError = false) {
  ui.banner.innerHTML = html;
  ui.banner.classList.toggle('err', isError);
  ui.banner.hidden = false;
}

// ---------- render ----------

function render() {
  const { rows, summary } = view.data;

  ui.summary.innerHTML = `
    <div class="card"><b>${summary.count}</b><span>items traded</span></div>
    <div class="card up"><b>${summary.up}</b><span>prices up ▲</span></div>
    <div class="card down"><b>${summary.down}</b><span>prices down ▼</span></div>
    <div class="card"><b>${summary.same}</b><span>unchanged</span></div>`;

  const q = view.q.toLowerCase();
  const fq = fold(q);
  const list = rows
    .filter((r) => view.cat === 'all' || r.category === view.cat)
    .filter((r) => {
      if (!q) return true;
      const text = [r.en, r.gu, r.commodity, r.variety, r.roman].join(' ').toLowerCase();
      if (text.includes(q)) return true;          // exact text, incl. Gujarati script
      // spelling-tolerant match on the English and English-letter Gujarati names
      return fq.length > 0 && [r.en, r.commodity, r.roman].some((s) =>
        String(s).toLowerCase().split(/[,()/]+/).some((part) => fold(part).includes(fq)));
    })
    .sort((a, b) => {
      const x = a[view.sort], y = b[view.sort];
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * view.dir;
    });
  // While searching, items whose name/spelling exactly equals the search come first ("bit" → Beetroot before Bitter gourd)
  if (q) {
    const exact = (r) => [r.en, r.gu, r.commodity, ...String(r.roman).split(','), ...String(r.en).split(/[()]/)]
      .some((s) => String(s).trim().toLowerCase() === q || (fq && fold(s) === fq));
    list.sort((a, b) => exact(b) - exact(a));
  }

  const squash = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');
  ui.tbody.innerHTML = list.map((r) => {
    // Hide variety when it is "Other" or just repeats the item name
    const v = squash(r.variety);
    const redundant = !v || v === 'other' || squash(r.commodity).includes(v) || squash(r.en).includes(v);
    const variety = redundant ? '' : ` · ${esc(r.variety)}`;
    const href = `/mandi/${r.slug}/${view.data.marketSlug}`;
    return `<tr data-href="${href}">
      <td class="name"><a href="${href}"><b>${esc(r.en)}</b></a><small>${esc(r.gu)}${r.roman ? ` <span class="roman">· ${esc(r.roman.split(',')[0])}</span>` : ''}${variety}</small></td>
      <td class="num"><span class="modal">${money(r.modal)}</span><small>${unitLabel()}</small></td>
      <td class="num range">${money(r.min)} – ${money(r.max)}</td>
      <td class="num">${changeCell(r)}</td>
    </tr>`;
  }).join('');

  ui.empty.hidden = list.length > 0;
  ui.empty.textContent = 'Nothing matches your search.';
}

function changeCell(r) {
  if (r.change == null) return '<span class="chg na">new</span>';
  if (r.change === 0) return '<span class="chg same">–</span>';
  const cls = r.change > 0 ? 'up' : 'down';
  const arrow = r.change > 0 ? '▲' : '▼';
  return `<span class="chg ${cls}" title="vs ${fmtDate(r.prevDate)}: ${money(r.prevModal)}">${arrow} ${Math.abs(r.changePct)}%</span>`;
}

// ---------- events ----------

ui.market.addEventListener('change', () => loadRates(view.followToday ? '' : ui.date.value));
ui.date.addEventListener('change', () => ui.date.value && loadRates(ui.date.value));
$('#today').addEventListener('click', () => loadRates());
ui.search.addEventListener('input', () => { view.q = ui.search.value.trim(); render(); });

document.querySelectorAll('.unit button').forEach((b) => b.addEventListener('click', () => {
  view.unit = localStorage.unit = b.dataset.unit;
  document.querySelectorAll('.unit button').forEach((x) => x.classList.toggle('on', x === b));
  render();
}));

$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  view.cat = b.dataset.cat;
  document.querySelectorAll('#chips button').forEach((x) => x.classList.toggle('on', x === b));
  render();
});

document.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
  const key = th.dataset.sort;
  view.dir = view.sort === key ? -view.dir : (key === 'en' ? 1 : -1);
  view.sort = key;
  render();
}));

// Whole row is clickable
ui.tbody.addEventListener('click', (e) => {
  if (e.target.closest('a')) return;
  const tr = e.target.closest('tr[data-href]');
  if (tr) location.href = tr.dataset.href;
});

init().catch((err) => {
  // Offline: the "could not reach the app server" banner already explains the missing data.
  if (!view.offline) showBanner(`<b>Error:</b> ${esc(err.message)}`, true);
});
