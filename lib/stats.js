// Turns the price history of one item at one market into the numbers shown on its page.
// All prices are Rs per quintal; the browser converts to per kg.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round = (v) => (v == null ? null : Math.round(v));
const pct = (now, before) => (before ? +(((now - before) / before) * 100).toFixed(1) : null);

/** Several varieties can trade on one day: combine them into one point per day. */
export function dailySeries(rows) {
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  const series = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rs]) => {
      const modal = round(avg(rs.map((r) => r.modal)));
      // a min/max of 0 means "not entered" in the source: fall back to the modal price
      const mins = rs.map((r) => r.min).filter((v) => v > 0);
      const maxs = rs.map((r) => r.max).filter((v) => v > 0);
      return {
        date,
        min: mins.length ? Math.min(...mins) : modal,
        max: maxs.length ? Math.max(...maxs) : modal,
        modal,
      };
    });
  flagSuspect(series);
  return series;
}

/**
 * The government data has a few typing mistakes (e.g. 750 instead of 3500).
 * A day is marked "suspect" when its numbers contradict each other, or its modal price is
 * more than 4x above / below the median of the 15 reports around it.
 * Suspect days stay in the date table (with a warning) but are left out of charts and statistics.
 */
function flagSuspect(series) {
  const W = 7;
  series.forEach((p, i) => {
    const reasons = [];
    if (p.min > p.max) reasons.push('min is higher than max');
    else if (p.modal < p.min || p.modal > p.max) reasons.push('modal is outside min–max');
    const around = series.slice(Math.max(0, i - W), i + W + 1).filter((q) => q !== p).map((q) => q.modal);
    if (around.length >= 6) {
      const m = median(around);
      if (p.modal > m * 4 || p.modal < m / 4) reasons.push(`far from nearby days (around ₹${Math.round(m)}/qtl)`);
    }
    if (reasons.length) p.suspect = reasons.join('; ');
    // a min or max wildly away from the day's own modal price is a typing mistake in the range only
    if (!p.suspect && (p.max > p.modal * 4 || p.min < p.modal / 4)) {
      p.badRange = true;
      p.suspect = 'min or max looks mistyped (range drawn at the modal price)';
    }
  });
}

/** Last report on or before `date`, but not older than `tolerance` days. */
function pointNear(series, date, tolerance = 10) {
  const floor = addDays(date, -tolerance);
  for (let i = series.length - 1; i >= 0; i--) {
    const p = series[i];
    if (p.date <= date) return p.date >= floor ? p : null;
  }
  return null;
}

export function itemStats(allSeries) {
  // statistics use only trustworthy days; the latest day is always shown as reported
  const series = allSeries
    .filter((p, i) => !p.suspect || p.badRange || i === allSeries.length - 1)
    .map((p) => (p.badRange ? { ...p, min: p.modal, max: p.modal } : p)); // modal is fine; ignore the bad range
  if (!series.length) return null;
  const latest = series.at(-1);
  const prev = series.at(-2) ?? null;
  const d = latest.date;

  const compare = (label, target) => {
    const p = pointNear(series, target);
    return p && p.date !== latest.date ? { label, date: p.date, modal: p.modal, change: latest.modal - p.modal, pct: pct(latest.modal, p.modal) } : { label, date: null };
  };

  const last30 = series.filter((p) => p.date > addDays(d, -30));
  const lo30 = last30.reduce((a, b) => (b.modal <= a.modal ? b : a)); // ties: most recent date
  const hi30 = last30.reduce((a, b) => (b.modal >= a.modal ? b : a));

  const week = series.filter((p) => p.date > addDays(d, -7));
  const prevWeek = series.filter((p) => p.date > addDays(d, -14) && p.date <= addDays(d, -7));
  const lastYearWeek = series.filter((p) => p.date > addDays(d, -372) && p.date <= addDays(d, -365));

  const allLow = series.reduce((a, b) => (b.modal <= a.modal ? b : a));
  const allHigh = series.reduce((a, b) => (b.modal >= a.modal ? b : a));

  // ----- monthly averages -----
  const monthMap = new Map();
  for (const p of series) {
    const k = p.date.slice(0, 7);
    if (!monthMap.has(k)) monthMap.set(k, []);
    monthMap.get(k).push(p.modal);
  }
  const monthly = [...monthMap.entries()].map(([month, v]) => ({ month, modal: round(avg(v)), days: v.length }));
  const last12 = monthly.filter((m) => m.month > addDays(d, -365).slice(0, 7));
  const m12Low = last12.length ? last12.reduce((a, b) => (b.modal < a.modal ? b : a)) : null;
  const m12High = last12.length ? last12.reduce((a, b) => (b.modal > a.modal ? b : a)) : null;

  // ----- seasonality: how each month compares with its year's average (full years only) -----
  const thisYear = Number(d.slice(0, 4));
  const years = new Map();
  for (const m of monthly) {
    const y = Number(m.month.slice(0, 4));
    if (y >= thisYear) continue;
    if (!years.has(y)) years.set(y, []);
    years.get(y).push(m);
  }
  const devs = Array.from({ length: 12 }, () => []);
  const usedYears = [];
  for (const [y, ms] of years) {
    if (ms.length < 9) continue; // skip years with too many missing months
    usedYears.push(y);
    const yAvg = avg(ms.map((m) => m.modal));
    for (const m of ms) devs[Number(m.month.slice(5)) - 1].push((m.modal / yAvg - 1) * 100);
  }
  const seasonal = usedYears.length
    ? MONTHS.map((name, i) => ({ month: name, pct: devs[i].length ? +avg(devs[i]).toFixed(1) : null }))
    : null;

  // ----- this year vs last year, month by month -----
  const yoy = [thisYear - 1, thisYear].map((y) => ({
    year: y,
    months: MONTHS.map((_, i) => monthMap.has(`${y}-${String(i + 1).padStart(2, '0')}`)
      ? round(avg(monthMap.get(`${y}-${String(i + 1).padStart(2, '0')}`))) : null),
  }));

  return {
    latest,
    prev,
    changes: [
      compare('Previous report', prev?.date ?? d),
      compare('1 week ago', addDays(d, -7)),
      compare('1 month ago', addDays(d, -30)),
      compare('3 months ago', addDays(d, -91)),
      compare('1 year ago', addDays(d, -365)),
    ],
    range30: { low: lo30, high: hi30, median: round(median(last30.map((p) => p.modal))), reports: last30.length },
    week: {
      avg: round(avg(week.map((p) => p.modal))), days: week.length,
      prevAvg: round(avg(prevWeek.map((p) => p.modal))),
      lastYearAvg: round(avg(lastYearWeek.map((p) => p.modal))),
    },
    allTime: { low: allLow, high: allHigh, since: series[0].date, reports: allSeries.length },
    suspectDays: allSeries.filter((p) => p.suspect).length,
    last12Months: { low: m12Low, high: m12High },
    reportDays13w: series.filter((p) => p.date > addDays(d, -91)).length,
    seasonal,
    seasonalYears: usedYears.sort(),
    yoy,
    monthly,
  };
}
