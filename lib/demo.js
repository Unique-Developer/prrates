// DEMO data so you can see the app before you have an API key.
// These numbers are made up (repeatable pseudo-random), NOT real mandi prices.
// The app shows a clear "Demo data" banner whenever this is used.

const ITEMS = [
  ['Tomato', 1800], ['Onion', 2200], ['Potato', 1500], ['Brinjal', 2000],
  ['Bhindi(Ladies Finger)', 3200], ['Cabbage', 1000], ['Cauliflower', 1600],
  ['Green Chilli', 3000], ['Capsicum', 3500], ['Bitter gourd', 3000],
  ['Bottle gourd', 1200], ['Ridgeguard(Tori)', 2600], ['Sponge gourd', 2400],
  ['Cucumbar(Kheera)', 1400], ['Carrot', 2200], ['Beetroot', 1800],
  ['Pumpkin', 900], ['Drumstick', 4500], ['Cluster beans', 3800],
  ['Cowpea(Veg)', 3400], ['French Beans (Frasbean)', 4000],
  ['Surat Beans (Papadi)', 5000], ['Indian Beans (Seam)', 3600],
  ['Peas Wet', 4200], ['Elephant Yam (Suran)', 2800], ['Sweet Potato', 2000],
  ['Ginger(Green)', 5500], ['Coriander(Leaves)', 2500], ['Methi(Leaves)', 2200],
  ['Lemon', 4000], ['Banana - Green', 1600], ['Papaya (Raw)', 1200],
];

const MARKETS = [['Surat', 1], ['Bardoli(Kadod)', 0.95], ['Vyra', 0.9]];

function rand(seed) {
  // small deterministic hash -> 0..1
  let x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

/** Returns a flat list of made-up rows for the last `days` days. */
export function buildDemoRows(days = 730) {
  const all = [];
  for (const rows of buildDemoHistory(days).values()) all.push(...rows);
  return all;
}

function buildDemoHistory(days) {
  const history = new Map();
  const today = new Date();
  for (let d = days - 1; d >= 0; d--) {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    if (day.getDay() === 0) continue; // mandi closed on Sundays in this demo
    const iso = day.toISOString().slice(0, 10);
    const rows = [];
    MARKETS.forEach(([market, factor], mi) => {
      ITEMS.forEach(([commodity, base], i) => {
        if (mi > 0 && i % 3 === 0) return; // smaller markets trade fewer items
        // yearly season (cheap in spring, dear in autumn) + short ups and downs
        const season = 1 + 0.3 * Math.sin(((day.getMonth() - 5) / 12) * 2 * Math.PI + i);
        const wave = season * (1 + 0.08 * Math.sin((days - d) / 5 + i));
        const noise = 0.92 + rand(i * 97 + d * 13 + mi) * 0.16;
        const modal = Math.round((base * factor * wave * noise) / 10) * 10;
        rows.push({
          market, commodity, variety: 'Other', grade: 'FAQ', date: iso,
          min: Math.round(modal * 0.75 / 10) * 10,
          max: Math.round(modal * 1.25 / 10) * 10,
          modal,
        });
      });
    });
    history.set(iso, rows);
  }
  return history;
}
