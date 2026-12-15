# Surat Mandi Rates

A web app that shows the **daily wholesale vegetable (sabji) rates at the Surat APMC mandi**
and every other market in Surat district, using the Government of India's free open data API
(data.gov.in, data from Agmarknet). It stores **every price since 2002** and keeps adding each day.

**Home page** (`/`): rates for any market and any date, ₹/kg or ₹/quintal, Gujarati names,
search, categories, sorting, and the change since each item's previous report.

**Item page** (`/mandi/<item>/<market>`, e.g. `/mandi/tomato/surat`):
- today's price, min–max, change, and a plain-language summary
- price chart with 1M / 3M / 6M / 1Y / 3Y / All (long ranges show monthly averages), hover for details
- how the price moved: vs previous report, 1 week, 1 month, 3 months, 1 year ago
- key numbers: this week vs last week, same week last year, 30-day median, record high/low
- this year vs last year chart, and "which months are cheaper" seasonal chart
- varieties traded, the same item at other Surat district markets
- **every past date** in a table (with paging) + "check a date" picker + CSV download
- cost calculator and links to other items at the market

---

**Retail price log** (`/retail`): your own notes of what Blinkit, Instamart, local retail and local
organic shops charge. For each price: shop, item, type (regular / hybrid / organic / hybrid organic),
pack size and price (MRP optional). One item can get several prices at once: for Blinkit and
Instamart the form starts with a row for each type (regular, hybrid, organic, hybrid organic),
rows without a price are skipped, and "+ Add a pack" adds another size. Each shop remembers the
rows (types and pack sizes) you last saved with. At Local retail and Local organic, each save of an item on a
day is numbered as the next vendor (Vendor 1, Vendor 2, ...); the form shows the number before you save. It works out ₹/kg and how many times the Surat
mandi rate it is (same day, or the mandi's last report in the 7 days before). Entries are saved in `data/mandi.db`
(table `retail_prices`, included in the daily backups); "Download CSV" exports everything.
Each item page also shows the retail prices logged for that item.

**Shop rates** (`/shop-rates`): every logged price day by day for a date range (Today / 7 / 30 / 90 days
or any dates), filtered by shop and item, with the mandi rate and × next to each, and an "Average for
this period" table (item and type per row, one column per shop).

**Edit log** (`/edit-log`): the same list with **Edit** and **Delete** on every row. Any field can be
fixed (date, item, shop, vendor number, type, pack, price, MRP); ₹/kg is worked out again and the row
is marked "edited" (the time is kept in the CSV as `edited_at`).
How your entries are kept safe: each save is one transaction written straight to disk (all rows or none,
survives a power cut); the daily database backup in `data/backups/` includes them; and after every change
the whole log is also rewritten as plain text to `data/retail-prices.csv` (opens in Excel). Copy that file
somewhere else (Google Drive, phone) now and then. In demo mode (no API key) saving is refused rather
than kept in memory and lost.
From a phone on the same Wi-Fi, open `http://<this computer's IP>:3000/retail`.

**Admin login.** Adding, editing and deleting prices needs the admin password (`ADMIN_PASSWORD` in `.env`,
at least 10 characters). The Add prices and Edit log pages show a *Log in* box at the top; once logged in,
the browser stays logged in for 30 days (*Log out* button to end it). Without the password the pages still
show prices, but Save, Edit and Delete are hidden and the server refuses changes. Viewing rates and shop
prices never needs a login. If `ADMIN_PASSWORD` is empty, editing is switched off completely.

---

## How it works

```
 data.gov.in (2 datasets)  ──►  server.js + lib/sync.js  ──►  data/mandi.db (SQLite)  ──►  website
   • today's rates (live feed)       background jobs              every price, every day        public/
   • archive since 2002                                            + daily backups
```

1. **Data source.** Every APMC mandi reports prices to Agmarknet. data.gov.in publishes them as:
   - *Current Daily Price…* — today's rates, updated through the day
   - *Variety-wise Daily Market Prices…* — the full archive, updated nightly
   Each row has min, max and **modal** price (the price most lots sold at), in ₹ per quintal (100 kg).
2. **Database (`lib/db.js`).** All prices go into `data/mandi.db`, a SQLite file. SQLite is built into
   Node, so nothing extra to install. One row per item, variety, market and day.
3. **Background jobs (`lib/sync.js`).**
   | Job | When | What |
   |---|---|---|
   | today | every 3 h (retries after 15 min if it fails) | today's rates from the live feed |
   | backfill | once, on first start | imports the whole archive (≈385,000 rows, ~15 min). Remembers its position, so a restart continues where it stopped |
   | gaps | every 6 h | re-downloads recent days from the archive. **If the app was off or a fetch failed, missing days are filled in automatically** (up to 400 days back) |
   | backup | once a day (and right after the history import) | copies the database to `data/backups/`, and a second copy to `BACKUP_COPY_DIR` |
4. **Same item, different spellings.** The government data spells items differently across datasets and
   years ("Peas Wet", "Pea Pod/Pea Cod/हरी मटर"…). `lib/names.js` maps them all to one standard name
   (plus Gujarati name and category). The archive's record replaces the same-day live-feed record,
   so each item has one price per day.
5. **Website (`public/`).** Plain HTML/CSS/JavaScript; charts are hand-made SVG (`public/charts.js`).

### What happens when things go wrong

| Problem | What the app does |
|---|---|
| Government API down / slow / rate-limited | Retries (3 s, 6 s, 12 s…), logs the error, keeps showing saved data with a notice, tries again in 15 min |
| Some days never fetched (app off, network down) | The *gaps* job fetches those days from the archive later |
| App crashes or power cut while saving | Each save is one transaction (all rows or none) and SQLite's WAL journal keeps the file safe |
| Database file damaged or missing | On start-up it is checked; if damaged it is set aside, and the newest backup (from `data/backups/` or `BACKUP_COPY_DIR`) is restored |
| Whole disk / `data/` folder lost | Point `BACKUP_COPY_DIR` at the second copy and start: the database is restored from it |
| Two copies started by mistake | The second one stops at once with a message (`data/app.lock`) |
| A bug in one request | Caught and logged; the server keeps running |

Backups you'll find in `data/`:
- `mandi.db` — the database (this is the important file)
- `backups/mandi-YYYY-MM-DD.db` — daily copies, last 14 kept
- `raw/YYYY-MM-DD.json` — exactly what the government API returned each day, last 60 kept

**Second copy on another disk (important).** Set `BACKUP_COPY_DIR` in `.env` to a folder that is *not* on the
same disk as `data/`, for example a Google Drive or OneDrive synced folder (`G:/My Drive/mandi-backups`) or
a second disk. Every daily backup (last 14) and `retail-prices.csv` are then copied there automatically.
Without it, the app warns at start-up: a lost disk would lose the database *and* its backups.

To make a backup right now: `npm run backup` (safe while the app runs; replaces today's backup).
Copy backup files, not `mandi.db` itself: the app may be writing to `mandi.db` while it runs.

### Files

| File | What it does |
|---|---|
| `server.js` | Web server and JSON API |
| `lib/mandiApi.js` | Calls data.gov.in, paging, retries, cleans up rows |
| `lib/db.js` | Database: saving, safety checks, backups, second copy, restore |
| `lib/security.js` | Admin login, security headers, rate limits |
| `lib/lock.js` | Stops a second copy of the app from using `data/` |
| `public/auth.js` | Log in / Log out box on the Add prices and Edit log pages |
| `scripts/backup.js` | `npm run backup`: a backup right now |
| `lib/sync.js` | Background jobs listed above |
| `lib/stats.js` | Numbers for the item page (changes, medians, seasonality…) |
| `lib/names.js` | Standard English + Gujarati names and categories. **Add new items here** |
| `lib/demo.js` | Made-up data, used only when there is no API key |
| `public/index.html`, `app.js` | Home page |
| `public/item.html`, `item.js` | Item page |
| `public/charts.js`, `style.css` | Charts and styling |
| `public/manifest.webmanifest`, `sw.js`, `pwa.js` | Installable app (PWA): app details, offline cache, offline note |
| `public/icons/`, `scripts/make-icons.js` | App icons. Run `node scripts/make-icons.js` to redraw them |
| `.env` | Your API key, admin password and settings (never share or commit it). `.env.example` lists every setting |

### API endpoints

- `GET /api/status` — mode, import progress, last fetches, markets
- `GET /api/rates?market=Surat&date=2026-12-15` — all items for a market and day (closest earlier day if none)
- `GET /api/item?market=surat&item=tomato` — everything for the item page
- `GET /api/item.csv?market=surat&item=tomato` — full price history as a spreadsheet
- `POST /api/login` `{password}`, `POST /api/logout`, `GET /api/session` — admin login (adding, editing, deleting retail prices needs it)

Every visitor may make 300 API requests a minute, 60 changes a minute, and 10 login attempts per 15 minutes.

---

## Run it on your computer

1. Install Node.js 22.5 or newer (https://nodejs.org).
2. Install packages: `npm install`
3. Get a free API key: sign up at https://www.data.gov.in → **My Account** → **Generate API key**.
4. `Copy-Item .env.example .env`, then paste the key after `DATA_GOV_API_KEY=`, choose an `ADMIN_PASSWORD`
   (10+ characters) and set `BACKUP_COPY_DIR` (see *Backups* above).
5. Start: `npm start` and open http://localhost:3000

The first start imports the whole archive in the background (about 15 minutes); the site works
during the import. Without a key the app shows clearly-marked **demo data**.

**Only run one copy at a time.** Two copies would both download and write to the same database, so a second
copy refuses to start. Stop the running one first (Ctrl+C in its window).

## Look and feel (Proud Root brand)

The design follows the *Proud Root brand and design guide v1*: Root Forest + Harvest Cream, Sage
supporting surfaces, one Fresh Citrus highlight per screen (the "Today" pill/badge), Earth Clay only
for decoration, Fraunces headings, Manrope body, Noto Sans Gujarati, pill buttons ≥ 44 px, calm
150–250 ms motion. All colours, radii and shadows are CSS variables at the top of `public/style.css`.

The UI uses a soft **neumorphic** style (raised cards, pressed inputs). The brand guide itself says
"rules, not shadows", so the shadows are kept subtle, tinted with brand colours, and every surface
also has a 1 px hairline. To go fully flat and guide-compliant, set `--depth: 0;` in `style.css`
(`0.5` = half-strength shadows).

## Checking that the saved data is correct

```powershell
npm run verify
```

Downloads the whole government archive again (10–15 min) and compares **every** saved price with it:
missing rows, different prices, rows that should not be there, and "name clashes" (two different
products that `lib/names.js` would save under one name). `npm run verify -- --fix` repairs what it finds.
Run it once in a while, or after changing `lib/names.js`.

**Mistakes in the government data itself.** About 0.1% of days have impossible or wildly off numbers
(min above max, or e.g. ₹750 on a day when the item traded around ₹3,500). The app keeps them exactly
as published, but marks them ⚠ in the item page's date table and leaves them out of charts,
averages and record highs/lows (see `flagSuspect` in `lib/stats.js`).

## Things to know about the data

- Mandis report through the day; the full day's list usually appears by evening. Sundays and
  holidays have no report: picking such a date shows the closest earlier day.
- Prices are **wholesale auction** rates at the APMC, not shop prices.
- If an item shows without a Gujarati name or in "Other", add a line to `lib/names.js` and
  restart: saved rows are updated to the new name automatically.
- Data licence: Government Open Data License – India. Keep the source credit.

## Putting it online

The app needs a server that keeps running (for the daily jobs) and a database that survives restarts.
- **Render (free) + Turso (free database)**: step-by-step guide in [deploy/RENDER-TURSO.md](deploy/RENDER-TURSO.md).
  The data lives in Turso (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`), because Render's free disk is wiped on every restart.
- **A small VPS**: run with `pm2 start npm -- start`, Nginx in front for your domain + HTTPS.
- **Oracle Cloud Always Free (no cost)**: step-by-step guide and one-command upload in [deploy/ORACLE-CLOUD.md](deploy/ORACLE-CLOUD.md).

Before going live, set these as environment variables on the host:

| Setting | Why |
|---|---|
| `DATA_GOV_API_KEY` | live data |
| `ADMIN_PASSWORD` | a long, unique password: without it nobody can add or change prices |
| `BACKUP_COPY_DIR` | a folder **not** on the app's disk (on Render/Railway: a second volume, or sync it to cloud storage) |
| `TRUST_PROXY=1` | the host puts a proxy in front of the app: needed so rate limits see each visitor's real address and login cookies are marked HTTPS-only |

Use HTTPS only (the login cookie and the installable app need it). Run a single instance: the database and
the in-memory rate limits are for one server.

## Install as an app (PWA)

The site is a Progressive Web App. On a phone, open it in Chrome and choose **Install app** / **Add to Home screen**
(Safari on iPhone: Share → **Add to Home Screen**). It then opens full-screen with its own icon.

- Install only works over **HTTPS** (or on `localhost`), so put it online with HTTPS first.
- Offline, the app shows the rates and item pages you last opened on that device, and a small "Offline" note.
- Pages always load fresh when online. Changed CSS/JS shows up from the second visit; bump `VERSION` at the top of `public/sw.js` to clear old cached files at once.
