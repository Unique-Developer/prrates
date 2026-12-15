// Shared bits for the Shop rates and Edit log pages: formatting + the date/shop/item filters
export const $ = (s) => document.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const rs = (v) => '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const fmtDate = (iso, opts = {}) => new Date(iso + 'T00:00:00')
  .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...opts });
export const packText = (q, u) => (u === 'g' || u === 'kg' ? `${q} ${u}` : `${q} ${u}${q > 1 && u === 'pc' ? 's' : ''}`);
export const times = (e) => (e.perKg && e.mandi ? e.perKg / e.mandi.perKg : null);

export function showError(msg) {
  $('#banner').hidden = !msg;
  $('#banner').textContent = msg || '';
}

/**
 * Wires the filter panel. Filters are kept in the address bar (?source=&item=&from=&to=)
 * so a reload or a shared link shows the same view. Calls onChange(filters) on every change.
 */
export async function setupFilters({ defaultDays, shopChips, onChange }) {
  const meta = await (await fetch('/api/retail/items')).json();
  const url = new URLSearchParams(location.search);
  const today = todayIST();
  const f = {
    source: meta.sources[url.get('source')] ? url.get('source') : '',
    item: url.get('item') || '',
    to: url.get('to') || today,
    from: url.get('from') || addDays(today, -defaultDays),
  };

  // shop: segmented chips or a select
  const shops = [['', 'All shops'], ...Object.entries(meta.sources)];
  if (shopChips) {
    $('#f-source').innerHTML = shops.map(([k, l]) => `<button type="button" data-k="${k}" class="${k === f.source ? 'on' : ''}">${esc(l)}</button>`).join('');
    $('#f-source').onclick = (e) => {
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      $('#f-source').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      f.source = b.dataset.k;
      changed();
    };
  } else {
    $('#f-source').innerHTML = shops.map(([k, l]) => `<option value="${k}" ${k === f.source ? 'selected' : ''}>${esc(l)}</option>`).join('');
    $('#f-source').onchange = () => { f.source = $('#f-source').value; changed(); };
  }

  // item: only items that have prices logged
  const used = meta.items.filter((i) => i.used).sort((a, b) => a.en.localeCompare(b.en));
  $('#f-item').innerHTML = '<option value="">All items</option>'
    + used.map((i) => `<option value="${esc(i.slug)}" ${i.slug === f.item ? 'selected' : ''}>${esc(i.en)}${i.gu ? ' · ' + esc(i.gu) : ''}</option>`).join('');
  $('#f-item').onchange = () => { f.item = $('#f-item').value; changed(); };

  Object.assign($('#f-from'), { value: f.from, max: today });
  Object.assign($('#f-to'), { value: f.to, max: today });
  $('#f-from').onchange = () => { if ($('#f-from').value) { f.from = $('#f-from').value; changed(); } };
  $('#f-to').onchange = () => { if ($('#f-to').value) { f.to = $('#f-to').value; changed(); } };
  $('#f-range').onclick = (e) => {
    const b = e.target.closest('button[data-days]');
    if (!b) return;
    f.to = today;
    f.from = addDays(today, -Number(b.dataset.days));
    $('#f-from').value = f.from;
    $('#f-to').value = f.to;
    changed();
  };

  function changed() {
    if (f.from > f.to) [f.from, f.to] = [f.to, f.from];
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    history.replaceState(null, '', `${location.pathname}?${p}`);
    onChange({ ...f });
  }
  changed();
  return meta;
}

/** Loads the prices for the current filters. */
export async function loadList(f) {
  const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
  const res = await fetch('/api/retail/list?' + p);
  if (!res.ok) throw new Error('Could not load prices');
  return res.json();
}
