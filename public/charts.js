// Small SVG chart helpers (no library needed).
// Every chart gets a hover/touch tooltip.

const NS = 'http://www.w3.org/2000/svg';

const fmtShort = (iso) => {
  const d = new Date(iso.length === 7 ? iso + '-01T00:00:00' : iso + 'T00:00:00');
  return iso.length === 7
    ? d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });
};

function niceTicks(lo, hi, count = 4) {
  if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
  const step0 = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const start = Math.floor(lo / step) * step;
  const ticks = [];
  for (let v = start; v <= hi + step * 0.001; v += step) ticks.push(+v.toFixed(6));
  if (ticks.at(-1) < hi) ticks.push(ticks.at(-1) + step);
  return ticks;
}

function attachTooltip(wrap, svg, xs, html, onIndex) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  wrap.append(tip);
  const move = (ev) => {
    const box = svg.getBoundingClientRect();
    const t = ev.touches?.[0] ?? ev;
    const x = ((t.clientX - box.left) / box.width) * svg.viewBox.baseVal.width;
    let best = 0;
    xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(xs[best] - x)) best = i; });
    tip.innerHTML = html(best);
    tip.hidden = false;
    const px = (xs[best] / svg.viewBox.baseVal.width) * box.width;
    tip.style.left = `${Math.min(Math.max(px, 70), box.width - 70)}px`;
    onIndex?.(best);
  };
  svg.addEventListener('mousemove', move);
  svg.addEventListener('touchstart', move, { passive: true });
  svg.addEventListener('touchmove', move, { passive: true });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; onIndex?.(null); });
}

/**
 * Price line with min-max band.
 * points: [{ date, min, max, modal }]   conv: price -> shown value   money: value -> text
 */
export function priceChart(el, points, { conv, money, unit }) {
  el.innerHTML = '';
  if (points.length < 2) {
    el.innerHTML = '<p class="muted">Not enough reports in this period for a chart.</p>';
    return;
  }
  const W = 720, H = 280, P = { l: 56, r: 14, t: 14, b: 30 };
  const lows = points.map((p) => conv(p.min)), highs = points.map((p) => conv(p.max));
  const ticks = niceTicks(Math.min(...lows), Math.max(...highs));
  const lo = ticks[0], hi = ticks.at(-1);
  const t0 = new Date(points[0].date).getTime(), t1 = new Date(points.at(-1).date).getTime();
  const x = (p) => P.l + ((new Date(p.date).getTime() - t0) / (t1 - t0 || 1)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b);
  const xs = points.map(x);

  // Split into segments where there is a long gap with no reports, so we don't draw a fake straight line
  const segs = [[]];
  points.forEach((p, i) => {
    if (i && new Date(p.date) - new Date(points[i - 1].date) > 45 * 86_400_000) segs.push([]);
    segs.at(-1).push(i);
  });
  const bands = segs.map((s) => `<polygon class="band" points="${
    s.map((i) => `${xs[i]},${y(conv(points[i].max))}`).join(' ')} ${
    s.map((i) => `${xs[i]},${y(conv(points[i].min))}`).reverse().join(' ')}"/>`).join('');
  const lines = segs.map((s) => s.length === 1
    ? `<circle class="cursor-dot" cx="${xs[s[0]]}" cy="${y(conv(points[s[0]].modal))}" r="2.5"/>`
    : `<polyline class="line" points="${s.map((i) => `${xs[i]},${y(conv(points[i].modal))}`).join(' ')}"/>`).join('');
  const labelIdx = [...new Set([0, Math.round((points.length - 1) / 3), Math.round((2 * (points.length - 1)) / 3), points.length - 1])];

  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Price chart">
    ${ticks.map((t) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/>
      <text x="${P.l - 8}" y="${y(t) + 4}" text-anchor="end">${money(t, true)}</text>`).join('')}
    ${bands}
    ${lines}
    ${labelIdx.map((i, k) => `<text x="${xs[i]}" y="${H - 8}" text-anchor="${k === 0 ? 'start' : k === labelIdx.length - 1 ? 'end' : 'middle'}">${fmtShort(points[i].date)}</text>`).join('')}
    <line class="cursor" y1="${P.t}" y2="${H - P.b}" visibility="hidden"/>
    <circle class="cursor-dot" r="4" visibility="hidden"/>
  </svg>`;
  const svg = el.querySelector('svg');
  const cursor = svg.querySelector('.cursor'), dot = svg.querySelector('.cursor-dot');
  attachTooltip(el, svg, xs,
    (i) => `<b>${fmtShort(points[i].date)}</b><br>Modal ${money(conv(points[i].modal))}${unit}<br><span>${money(conv(points[i].min))} – ${money(conv(points[i].max))}</span>`,
    (i) => {
      const vis = i == null ? 'hidden' : 'visible';
      cursor.setAttribute('visibility', vis); dot.setAttribute('visibility', vis);
      if (i == null) return;
      cursor.setAttribute('x1', xs[i]); cursor.setAttribute('x2', xs[i]);
      dot.setAttribute('cx', xs[i]); dot.setAttribute('cy', y(conv(points[i].modal)));
    });
}

/** Bars above/below zero, e.g. seasonal % vs yearly average. */
export function deviationBars(el, items) {
  const W = 720, H = 220, P = { l: 44, r: 10, t: 14, b: 26 };
  const vals = items.map((d) => d.pct ?? 0);
  const m = Math.max(10, ...vals.map(Math.abs));
  const y = (v) => P.t + (1 - (v + m) / (2 * m)) * (H - P.t - P.b);
  const bw = (W - P.l - P.r) / items.length;
  const xs = items.map((_, i) => P.l + bw * i + bw / 2);
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Seasonal pattern">
    ${[-m, 0, m].map((t) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/>
      <text x="${P.l - 6}" y="${y(t) + 4}" text-anchor="end">${t > 0 ? '+' : ''}${Math.round(t)}%</text>`).join('')}
    ${items.map((d, i) => d.pct == null ? '' : `<rect class="${d.pct > 0 ? 'bar-up' : 'bar-down'}"
      x="${xs[i] - bw * 0.35}" width="${bw * 0.7}" y="${Math.min(y(d.pct), y(0))}" height="${Math.abs(y(d.pct) - y(0))}" rx="2"/>`).join('')}
    ${items.map((d, i) => `<text x="${xs[i]}" y="${H - 8}" text-anchor="middle">${d.month}</text>`).join('')}
  </svg>`;
  attachTooltip(el, el.querySelector('svg'), xs, (i) =>
    `<b>${items[i].month}</b><br>${items[i].pct == null ? 'no data' : `${items[i].pct > 0 ? '+' : ''}${items[i].pct}% vs year average`}`);
}

/** Several lines over 12 months (this year vs last year). */
export function monthLines(el, series, { conv, money, unit }) {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const W = 720, H = 240, P = { l: 56, r: 14, t: 14, b: 26 };
  const all = series.flatMap((s) => s.months.filter((v) => v != null).map(conv));
  if (!all.length) { el.innerHTML = '<p class="muted">No data yet.</p>'; return; }
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const lo = ticks[0], hi = ticks.at(-1);
  const xs = MONTHS.map((_, i) => P.l + (i / 11) * (W - P.l - P.r));
  const y = (v) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b);
  const path = (months) => {
    let d = '', pen = false;
    months.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${xs[i]},${y(conv(v))} `;
      pen = true;
    });
    return d;
  };
  el.innerHTML = `<div class="legend">${series.map((s, k) => `<span class="lg lg${k}">${s.year}</span>`).join('')}</div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="This year vs last year">
    ${ticks.map((t) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/>
      <text x="${P.l - 8}" y="${y(t) + 4}" text-anchor="end">${money(t, true)}</text>`).join('')}
    ${series.map((s, k) => `<path class="yline yline${k}" d="${path(s.months)}"/>
      ${s.months.map((v, i) => v == null ? '' : `<circle class="ydot${k}" cx="${xs[i]}" cy="${y(conv(v))}" r="3"/>`).join('')}`).join('')}
    ${MONTHS.map((m, i) => `<text x="${xs[i]}" y="${H - 8}" text-anchor="middle">${m}</text>`).join('')}
  </svg>`;
  attachTooltip(el, el.querySelector('svg'), xs, (i) => `<b>${MONTHS[i]}</b>` + series.map((s) =>
    `<br>${s.year}: ${s.months[i] == null ? '—' : money(conv(s.months[i])) + unit}`).join(''));
}
