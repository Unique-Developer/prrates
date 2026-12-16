// Retail price log: quick entry form (several prices per item at once) + "retail vs mandi" table for one day
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const rs = (v) => '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const fmtDate = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const packText = (q, u) => (u === 'g' || u === 'kg' ? `${q} ${u}` : `${q} ${u}${q > 1 && u === 'pc' ? 's' : ''}`);
const perKg = (price, q, u) => (u === 'kg' ? price / q : u === 'g' ? (price / q) * 1000 : null);
const itemLabel = (i) => `${i.en}${i.gu ? ' · ' + i.gu : ''}`;

const state = {
  items: [],               // [{commodity, en, gu, roman, slug, used}]
  sources: {}, varieties: {}, units: ['g', 'kg', 'pc', 'bunch'],
  source: localStorage.retailSource || 'blinkit',
  day: todayIST(),
};

// Starting rows for each shop. Online shops list several types of the same item,
// so all four types are ready to fill in. Each shop then remembers the rows you last saved with.
const FOUR_TYPES = ['regular', 'hybrid', 'organic', 'hybrid_organic'].map((variety) => ({ variety, qty: 500, unit: 'g' }));
const DEFAULT_ROWS = {
  blinkit: FOUR_TYPES,
  instamart: FOUR_TYPES,
  local: [{ variety: 'regular', qty: 1, unit: 'kg' }],
  local_organic: [{ variety: 'organic', qty: 1, unit: 'kg' }],
};
function savedLayout(source) {
  try { return JSON.parse(localStorage['retailRows_' + source] || 'null'); } catch { return null; }
}

function showError(msg) {
  $('#banner').hidden = !msg;
  $('#banner').textContent = msg || '';
}

// ---------- form ----------
function segmented(el, options, current, onPick) {
  el.innerHTML = Object.entries(options)
    .map(([k, label]) => `<button type="button" data-k="${k}" class="${k === current ? 'on' : ''}">${esc(label)}</button>`).join('');
  el.onclick = (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    onPick(b.dataset.k);
  };
}

/** Finds the item the user typed: English, Gujarati, romanised Gujarati or the mandi name. */
function matchItem(text) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  return state.items.find((i) => itemLabel(i).toLowerCase() === t)
    ?? state.items.find((i) => [i.en, i.gu, i.commodity].some((n) => n && n.toLowerCase() === t))
    ?? state.items.find((i) => (i.roman || '').toLowerCase().split(/,\s*/).includes(t))
    ?? null;
}

/** Name for a new item: spaces tidied, first letter capital ("green garlic" -> "Green garlic"). */
const newItemName = (text) => text.trim().replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase());

function renderItemList() {
  $('#items').innerHTML = state.items
    .map((i) => `<option value="${esc(itemLabel(i))}">${esc(i.roman ? i.roman.split(',')[0] : '')}</option>`).join('');
}

/** Shows "+ Add … as new item" when the typed name is not in the list. */
function updateNewItem() {
  const typed = $('#item').value.trim();
  const show = !!typed && !matchItem(typed) && !state.readOnly && newItemName(typed).length <= 80;
  $('#new-item').hidden = !show;
  if (show) $('#new-item').innerHTML = `+ Add <b>${esc(newItemName(typed))}</b> as new item`;
}

/** Adds a new item to the list. It is kept for good once a price is saved for it. */
function createItem() {
  const name = newItemName($('#item').value);
  if (!name || matchItem(name)) return;
  const item = { commodity: name, slug: '', en: name, gu: '', roman: '', category: 'other', used: 0 };
  state.items.push(item);
  renderItemList();
  $('#item').value = itemLabel(item);
  updateRows();
  updateVendorNote();
  rowEls()[0]?.querySelector('.r-price').focus();
}

function renderQuickItems() {
  const top = state.items.filter((i) => i.used).slice(0, 10);
  const fallback = ['Tomato', 'Potato', 'Onion', 'Ladies finger (Bhindi)', 'Brinjal', 'Green chilli', 'Cauliflower', 'Cabbage', 'Coriander'];
  const list = top.length >= 5 ? top : [...top, ...state.items.filter((i) => fallback.some((f) => i.en.startsWith(f)) && !top.includes(i))].slice(0, 10);
  $('#quick-items').innerHTML = list
    .map((i) => `<button type="button" data-c="${esc(i.commodity)}">${esc(i.en.replace(/ \(.*\)$/, ''))}</button>`).join('');
}

// ----- price rows (one row = one pack: type, size, price) -----
function rowHtml(r) {
  const opt = (pairs, cur) => pairs.map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
  return `<div class="rgrid-row" role="row">
    <select class="r-variety" aria-label="Type">${opt(Object.entries(state.varieties), r.variety)}</select>
    <span class="r-pack">
      <input class="r-qty" type="number" min="0" step="any" value="${esc(r.qty)}" aria-label="Pack size" />
      <select class="r-unit" aria-label="Pack unit">${opt(state.units.map((u) => [u, u]), r.unit)}</select>
    </span>
    <input class="r-price" type="number" min="0" step="any" inputmode="decimal" placeholder="₹" aria-label="Price paid" />
    <input class="r-mrp" type="number" min="0" step="any" inputmode="decimal" placeholder="optional" aria-label="MRP" />
    <span class="r-kg num muted">—</span>
    <button type="button" class="del r-del" title="Remove this row" aria-label="Remove row">×</button>
  </div>`;
}

const rowEls = () => [...document.querySelectorAll('#rows .rgrid-row')];
const readRow = (el) => ({
  variety: el.querySelector('.r-variety').value,
  qty: el.querySelector('.r-qty').value,
  unit: el.querySelector('.r-unit').value,
  price: el.querySelector('.r-price').value.trim(),
  mrp: el.querySelector('.r-mrp').value.trim(),
});

function setRows(rows) {
  rowEls().forEach((el) => el.remove());
  $('#rows').insertAdjacentHTML('beforeend', rows.map(rowHtml).join(''));
  updateRows();
}

function updateRows() {
  for (const el of rowEls()) {
    const r = readRow(el);
    const pk = Number(r.price) > 0 && Number(r.qty) > 0 ? perKg(Number(r.price), Number(r.qty), r.unit) : null;
    el.querySelector('.r-kg').textContent = pk ? rs(pk.toFixed(2)) : '—';
    el.classList.toggle('filled', !!r.price);
  }
  const n = rowEls().filter((el) => readRow(el).price).length;
  $('#save').textContent = n > 1 ? `Save ${n} prices` : 'Save price';
  const typed = $('#item').value.trim();
  updateNewItem();
  if (typed && !matchItem(typed)) $('#preview').textContent = 'Not in the list: pick a suggestion, or add it as a new item.';
  else if ($('#preview').dataset.kind !== 'saved') $('#preview').textContent = '';
}

// Local shops: each save of an item on a day is the next vendor (Vendor 1, 2, 3...)
const VENDOR_SHOPS = new Set(['local', 'local_organic']);
let vendorAsk = 0;
async function updateVendorNote() {
  const note = $('#vendor-note');
  const item = matchItem($('#item').value);
  if (!VENDOR_SHOPS.has(state.source) || !item || !$('#date').value) { note.hidden = true; return; }
  const ask = ++vendorAsk;
  try {
    const p = new URLSearchParams({ date: $('#date').value, commodity: item.commodity, source: state.source });
    const { vendor } = await (await fetch('/api/retail/next-vendor?' + p)).json();
    if (ask !== vendorAsk || !vendor) return;   // a newer question was asked meanwhile
    note.innerHTML = `Saves as <b>Vendor ${vendor}</b>${vendor > 1 ? ` (${vendor - 1} already logged for ${esc(item.en)} today)` : ''}`;
    note.hidden = false;
  } catch { note.hidden = true; }
}

/** Puts in the shop's rows, unless prices are already typed in (then they are kept). */
function rowsForShop(source) {
  if (rowEls().some((el) => readRow(el).price)) return;
  setRows(savedLayout(source) ?? DEFAULT_ROWS[source] ?? DEFAULT_ROWS.local);
}

async function loadItems() {
  const res = await fetch('/api/retail/items');
  const d = await res.json();
  Object.assign(state, { items: d.items, sources: d.sources, varieties: d.varieties, units: d.units });
  if (!state.sources[state.source]) state.source = 'blinkit';
  if (d.canSave === false) {
    showError('Demo mode: prices can not be saved, because the app has no data.gov.in API key (.env). Add the key and restart the app.');
    $('#save').disabled = true;
    state.readOnly = true;
  }
  renderItemList();
  segmented($('#source'), d.sources, state.source, (k) => { state.source = k; localStorage.retailSource = k; rowsForShop(k); updateVendorNote(); });
  renderQuickItems();
  rowsForShop(state.source);
}

function bindForm() {
  $('#date').value = todayIST();
  $('#date').max = todayIST();
  $('#quick-items').onclick = (e) => {
    const b = e.target.closest('button[data-c]');
    if (!b) return;
    $('#item').value = itemLabel(state.items.find((x) => x.commodity === b.dataset.c));
    updateRows();
    updateVendorNote();
    rowEls()[0]?.querySelector('.r-price').focus();
  };
  $('#new-item').onclick = createItem;
  $('#item').addEventListener('keydown', (e) => {
    // Enter on a name that is not in the list adds it, instead of trying to save
    if (e.key === 'Enter' && !$('#new-item').hidden) { e.preventDefault(); createItem(); }
  });
  $('#item').addEventListener('input', () => { delete $('#preview').dataset.kind; updateRows(); updateVendorNote(); });
  $('#date').addEventListener('change', updateVendorNote);
  $('#rows').addEventListener('input', updateRows);
  $('#rows').addEventListener('change', updateRows);
  $('#rows').addEventListener('click', (e) => {
    const b = e.target.closest('.r-del');
    if (!b) return;
    b.closest('.rgrid-row').remove();
    if (!rowEls().length) setRows([{ variety: 'regular', qty: 500, unit: 'g' }]);
    updateRows();
  });
  $('#add-row').onclick = () => {
    const last = rowEls().at(-1);
    const base = last ? readRow(last) : { variety: 'regular', qty: 500, unit: 'g' };
    $('#rows').insertAdjacentHTML('beforeend', rowHtml(base));
    updateRows();
    rowEls().at(-1).querySelector('.r-qty').focus();
  };

  $('#form').onsubmit = async (e) => {
    e.preventDefault();
    const item = matchItem($('#item').value);
    if (!item) { showError('Choose the item from the suggestions list, or tap "+ Add as new item".'); $('#item').focus(); return; }
    const all = rowEls().map(readRow);
    const filled = all.filter((r) => r.price);
    if (!filled.length) { showError('Type at least one price.'); rowEls()[0]?.querySelector('.r-price').focus(); return; }
    const body = {
      date: $('#date').value, commodity: item.commodity, source: state.source,
      entries: filled.map((r) => ({ variety: r.variety, packQty: r.qty, packUnit: r.unit, price: r.price, mrp: r.mrp })),
    };
    $('#save').disabled = true;
    try {
      const res = await fetch('/api/retail', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'Could not save');
      showError('');
      // Remember this shop's rows (types and packs), then clear the item and prices for the next item
      const layout = all.map(({ variety, qty, unit }) => ({ variety, qty: Number(qty) || 1, unit }));
      localStorage['retailRows_' + state.source] = JSON.stringify(layout);
      $('#item').value = '';
      setRows(layout);
      $('#preview').dataset.kind = 'saved';
      const v = out.saved[0].vendor;
      $('#preview').innerHTML = `Saved ${out.saved.length} ${out.saved.length === 1 ? 'price' : 'prices'} for <b>${esc(item.en)}</b> at ${esc(state.sources[state.source])}${v ? ` as <b>Vendor ${v}</b>` : ''}: `
        + out.saved.map((x) => `${esc(x.varietyLabel)} ${packText(x.packQty, x.packUnit)} ${rs(x.price)}`).join(' · ');
      if (!item.used) { item.used = 1; renderQuickItems(); }
      state.day = body.date;
      $('#day').value = body.date;
      await loadDay();
      updateVendorNote();
      $('#item').focus();
    } catch (err) {
      showError(err.message);
    } finally {
      $('#save').disabled = !!state.readOnly;
    }
  };
}

// ---------- day table ----------
async function loadDay() {
  const res = await fetch(`/api/retail/day?date=${state.day}`);
  const d = await res.json();
  $('#day-title').textContent = d.date === d.today ? `Today, ${fmtDate(d.date)}` : fmtDate(d.date);
  $('#day-empty').hidden = d.items.length > 0;
  const cols = Object.entries(d.sources);
  if (!d.items.length) { $('#day-table').innerHTML = ''; return; }
  const order = Object.keys(d.varieties);

  const cell = (entries, mandi) => entries
    .sort((a, b) => (a.vendor ?? 0) - (b.vendor ?? 0) || order.indexOf(a.variety) - order.indexOf(b.variety) || (a.perKg ?? 1e9) - (b.perKg ?? 1e9))
    .map((e, i, all) => {
      const vendorHead = e.vendor && e.vendor !== all[i - 1]?.vendor ? `<div class="rvendor">Vendor ${e.vendor}</div>` : '';
      const times = mandi && e.perKg ? (e.perKg / mandi.perKg) : null;
      const main = e.perKg ? `${rs(e.perKg)}/kg` : `${rs(e.price)} / ${packText(e.packQty, e.packUnit)}`;
      return `${vendorHead}<div class="rentry">
        <b>${main}</b>${times ? ` <span class="times">${times.toFixed(1)}×</span>` : ''}
        <small>${esc(e.varietyLabel)} · ${packText(e.packQty, e.packUnit)} ${rs(e.price)}${e.mrp ? ` <s>${rs(e.mrp)}</s>` : ''}</small>
        <button type="button" class="del" data-id="${e.id}" title="Delete this entry" aria-label="Delete">×</button>
      </div>`;
    }).join('') || '<span class="muted">—</span>';

  $('#day-table').innerHTML = `
    <thead><tr><th>Item</th><th class="num">Mandi</th>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join('')}</tr></thead>
    <tbody>${d.items.map((it) => `
      <tr>
        <td class="name"><a href="/mandi/${it.slug}/${it.mandi ? it.mandi.marketSlug : 'surat'}"><b>${esc(it.en)}</b></a><small>${esc(it.gu)}</small></td>
        <td class="num">${it.mandi ? `<b>${rs(it.mandi.perKg)}/kg</b><small class="muted">${it.mandi.date === d.date ? 'same day' : 'from ' + it.mandi.date.slice(5).split('-').reverse().join('/')}</small>` : '<span class="muted">no report</span>'}</td>
        ${cols.map(([k]) => `<td>${cell(it.entries.filter((e) => e.source === k), it.mandi)}</td>`).join('')}
      </tr>`).join('')}
    </tbody>`;
}

function bindDay() {
  $('#day').value = state.day;
  $('#day').max = todayIST();
  $('#day').onchange = () => { if ($('#day').value) { state.day = $('#day').value; loadDay(); } };
  $('#day-table').onclick = async (e) => {
    const b = e.target.closest('button.del');
    if (!b || !confirm('Delete this price?')) return;
    const res = await fetch(`/api/retail/${b.dataset.id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) showError('Could not delete');
    loadDay();
  };
}

(async () => {
  try {
    bindForm();
    bindDay();
    await loadItems();
    await loadDay();
  } catch {
    showError('Could not reach the app server. Is it running?');
  }
})();
