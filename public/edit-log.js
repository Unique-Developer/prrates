// Edit log: every saved retail price, with Edit and Delete on each row
import { $, esc, rs, fmtDate, packText, times, todayIST, showError, setupFilters, loadList } from '/retail-common.js';

const state = { meta: null, filters: null, entries: [], editing: null };

async function refresh() {
  try {
    const d = await loadList(state.filters);
    state.entries = d.entries;
    state.editing = null;
    $('#f-count').textContent = `${d.entries.length}${d.truncated ? '+' : ''} prices from ${fmtDate(d.from)} to ${fmtDate(d.to)}`
      + (d.truncated ? ' (showing the newest 3,000; narrow the dates to see the rest)' : '');
    render();
  } catch (err) {
    showError(err.message);
  }
}

function render() {
  $('#empty').hidden = state.entries.length > 0;
  if (!state.entries.length) { $('#list').innerHTML = ''; return; }
  $('#list').innerHTML = `
    <thead><tr>
      <th>Date</th><th>Item</th><th>Shop</th><th class="num">Vendor</th><th>Type</th><th class="num">Pack</th>
      <th class="num">Price</th><th class="num">MRP</th><th class="num">₹/kg</th><th class="num">×</th><th></th>
    </tr></thead>
    <tbody>${state.entries.map((e) => (e.id === state.editing ? editRow(e) : viewRow(e))).join('')}</tbody>`;
  if (state.editing) $('#list tr.editing .e-price')?.focus();
}

function viewRow(e) {
  const x = times(e);
  return `<tr data-id="${e.id}">
    <td>${fmtDate(e.date)}</td>
    <td><b>${esc(e.en)}</b>${e.updatedAt ? ' <span class="tag" title="Edited">edited</span>' : ''}</td>
    <td>${esc(e.sourceLabel)}</td>
    <td class="num">${e.vendor ?? '—'}</td>
    <td>${esc(e.varietyLabel)}</td>
    <td class="num">${packText(e.packQty, e.packUnit)}</td>
    <td class="num"><b>${rs(e.price)}</b></td>
    <td class="num">${e.mrp ? rs(e.mrp) : '—'}</td>
    <td class="num">${e.perKg ? rs(e.perKg) : '—'}</td>
    <td class="num">${x ? x.toFixed(1) + '×' : '—'}</td>
    <td class="acts"><button type="button" class="sm" data-act="edit">Edit</button><button type="button" class="sm danger" data-act="del">Delete</button></td>
  </tr>`;
}

function editRow(e) {
  const m = state.meta;
  const opt = (pairs, cur) => pairs.map(([k, l]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const items = m.items.map((i) => [i.commodity, i.en]);
  if (!items.some(([c]) => c === e.commodity)) items.unshift([e.commodity, e.en]);
  const vendorShop = e.source === 'local' || e.source === 'local_organic';
  return `<tr data-id="${e.id}" class="editing">
    <td><input type="date" class="e-date" value="${e.date}" max="${todayIST()}" aria-label="Date" /></td>
    <td><select class="e-item" aria-label="Item">${opt(items, e.commodity)}</select></td>
    <td><select class="e-source" aria-label="Shop">${opt(Object.entries(m.sources), e.source)}</select></td>
    <td class="num"><input type="number" class="e-vendor" min="1" max="99" step="1" value="${e.vendor ?? ''}" ${vendorShop ? '' : 'disabled'} placeholder="auto" aria-label="Vendor number" /></td>
    <td><select class="e-variety" aria-label="Type">${opt(Object.entries(m.varieties), e.variety)}</select></td>
    <td class="num"><span class="e-pack"><input type="number" class="e-qty" min="0" step="any" value="${e.packQty}" aria-label="Pack size" /><select class="e-unit" aria-label="Pack unit">${opt(m.units.map((u) => [u, u]), e.packUnit)}</select></span></td>
    <td class="num"><input type="number" class="e-price" min="0" step="any" value="${e.price}" aria-label="Price" /></td>
    <td class="num"><input type="number" class="e-mrp" min="0" step="any" value="${e.mrp ?? ''}" placeholder="—" aria-label="MRP" /></td>
    <td class="num e-kg">${e.perKg ? rs(e.perKg) : '—'}</td>
    <td></td>
    <td class="acts"><button type="button" class="sm btn-primary" data-act="save">Save</button><button type="button" class="sm" data-act="cancel">Cancel</button></td>
  </tr>`;
}

function readEdit(tr) {
  const v = (c) => tr.querySelector(c).value;
  return {
    date: v('.e-date'), commodity: v('.e-item'), source: v('.e-source'), vendor: v('.e-vendor'),
    variety: v('.e-variety'), packQty: v('.e-qty'), packUnit: v('.e-unit'), price: v('.e-price'), mrp: v('.e-mrp'),
  };
}

function bind() {
  $('#list').addEventListener('input', (ev) => {
    const tr = ev.target.closest('tr.editing');
    if (!tr) return;
    const r = readEdit(tr);
    const q = Number(r.packQty), p = Number(r.price);
    const pk = q > 0 && p > 0 ? (r.packUnit === 'kg' ? p / q : r.packUnit === 'g' ? (p / q) * 1000 : null) : null;
    tr.querySelector('.e-kg').textContent = pk ? rs(pk.toFixed(2)) : '—';
  });
  $('#list').addEventListener('change', (ev) => {
    if (!ev.target.matches('.e-source')) return;
    const tr = ev.target.closest('tr');
    const vendorShop = ev.target.value === 'local' || ev.target.value === 'local_organic';
    const box = tr.querySelector('.e-vendor');
    box.disabled = !vendorShop;
    if (!vendorShop) box.value = '';
  });
  $('#list').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    const tr = b.closest('tr');
    const id = Number(tr.dataset.id);
    const e = state.entries.find((x) => x.id === id);
    const act = b.dataset.act;

    if (act === 'edit') {
      if (state.editing && state.editing !== id && !confirm('Leave the row you are editing without saving?')) return;
      state.editing = id;
      render();
    } else if (act === 'cancel') {
      state.editing = null;
      render();
    } else if (act === 'save') {
      b.disabled = true;
      try {
        const res = await fetch(`/api/retail/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(readEdit(tr)) });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error || 'Could not save');
        showError('');
        Object.assign(e, out, { en: state.meta.items.find((i) => i.commodity === out.commodity)?.en ?? out.commodity });
        state.editing = null;
        render();
        flash(id);
      } catch (err) {
        showError(err.message);
        b.disabled = false;
      }
    } else if (act === 'del') {
      const what = `${e.en}, ${e.sourceLabel}${e.vendor ? ' vendor ' + e.vendor : ''}, ${e.varietyLabel} ${packText(e.packQty, e.packUnit)} ${rs(e.price)} on ${fmtDate(e.date)}`;
      if (!confirm(`Delete this price? It cannot be undone.\n\n${what}`)) return;
      const res = await fetch(`/api/retail/${id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) { showError((await res.json().catch(() => ({}))).error || 'Could not delete'); return; }
      state.entries = state.entries.filter((x) => x.id !== id);
      render();
    }
  });
  // Enter saves, Escape cancels while editing
  $('#list').addEventListener('keydown', (ev) => {
    const tr = ev.target.closest('tr.editing');
    if (!tr) return;
    if (ev.key === 'Enter') { ev.preventDefault(); tr.querySelector('[data-act=save]').click(); }
    if (ev.key === 'Escape') { state.editing = null; render(); }
  });
}

function flash(id) {
  const tr = document.querySelector(`#list tr[data-id="${id}"]`);
  if (!tr) return;
  tr.classList.add('saved');
  setTimeout(() => tr.classList.remove('saved'), 1600);
}

(async () => {
  try {
    bind();
    state.meta = await setupFilters({
      defaultDays: 7,
      shopChips: false,
      onChange: (f) => { state.filters = f; if (state.meta) refresh(); },
    });
    if (state.meta.canSave === false) showError('Demo mode: prices can not be changed, because the app has no data.gov.in API key (.env).');
    refresh();
  } catch {
    showError('Could not reach the app server. Is it running?');
  }
})();
