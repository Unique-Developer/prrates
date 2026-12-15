# Put Surat Mandi Rates online for free: Render + Turso

- **Turso** (free) holds the database. Render's free disk is wiped on every restart, so the data can't live there.
- **Render** (free) runs the app and gives it an HTTPS address like `https://surat-mandi-rates.onrender.com`.
- **cron-job.org** (free) visits the site every 10 minutes, so Render doesn't put it to sleep and the daily
  price downloads keep running.

Steps 1–5 are done once. Free plans change: check them when you sign up.

## 1. Create the Turso database
1. Sign up at https://turso.tech (you can log in with GitHub).
2. **Create database**, for example `surat-mandi`. Pick the location closest to India (Mumbai if it is offered).
3. On the database page copy its **URL** (`libsql://surat-mandi-<you>.turso.io`), then **Create token**
   (read and write) and copy the token.
4. In the project folder on this PC:

```powershell
Copy-Item .env.turso.example .env.turso
```

```powershell
notepad .env.turso
```

   Paste the URL and token, then save. Don't put these two lines in `.env`: the app on this PC would then
   write to the online database too.

## 2. Copy your current data into Turso
This copies the ~384,000 mandi prices, your retail prices and the login secret, so the server doesn't need the
15-minute government import. It takes a few minutes.

```powershell
npm run import:turso
```

## 3. Put the code on GitHub (private)
Render deploys from a Git repository. `.gitignore` already keeps `.env`, `.env.turso` and `data/` out of it.
1. Create an empty **private** repository at https://github.com/new, for example `surat-mandi-rates`.
2. In the project folder:

```powershell
git init
```

```powershell
git add .
```

```powershell
git commit -m "Surat Mandi Rates"
```

```powershell
git branch -M main
```

```powershell
git remote add origin https://github.com/<your-name>/surat-mandi-rates.git
```

```powershell
git push -u origin main
```

Before `git commit`, check that `git status` lists no `.env`, `.env.turso` or `data/` files.

## 4. Create the Render service
1. Sign up at https://render.com and connect your GitHub account.
2. **New → Blueprint**, pick the repository. Render reads `render.yaml` (free plan, Singapore region, Node 24).
3. Fill in the four secrets it asks for:
   - `DATA_GOV_API_KEY`: your data.gov.in key (same as in `.env`)
   - `ADMIN_PASSWORD`: your admin password (same as in `.env` keeps your current login working)
   - `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`: from `.env.turso`
4. **Apply**. The first build takes a few minutes. The log should show `using Turso database` and
   `running at ... (mode: live, Turso)`. Open the `.onrender.com` address.

## 5. Keep it awake
1. Sign up at https://cron-job.org.
2. **Create cronjob**: URL `https://<your-app>.onrender.com/healthz`, every **10 minutes**.
   `/healthz` doesn't touch the database, so these visits cost nothing from Turso's free reads.

Render gives 750 free hours a month and a month has at most 744, so this works when it is your **only** free
Render service.

## Day to day
| Task | How |
|---|---|
| Add retail prices | On the website (log in with the admin password). |
| Update the app | Change the code, `git add .`, `git commit -m "..."`, `git push`: Render deploys by itself. |
| Back up to this PC (weekly) | `npm run backup:turso` → `turso-backups\mandi-YYYY-MM-DD.db` |
| Put a backup back into Turso | `npm run import:turso -- turso-backups\mandi-YYYY-MM-DD.db --force` |
| Check prices against the government archive | `npm run verify:turso` (add `-- --fix` to repair) |
| Change a secret | Render → your service → **Environment**, then it restarts by itself. |

**Run one copy against Turso.** The app on this PC keeps using `data/mandi.db`, which no longer gets the retail
prices you add on the website. Use the website from now on.

## How it stays inside the free limits
Turso's free plan (500 million rows read, 10 million rows written a month) counts every row a query looks at.
- Page queries go through indexes: a page view looks at hundreds of rows, not the whole 384,000-row table.
- Answers are cached in memory until new prices arrive.
- The total price count on the home page is counted at most once a day.
- A download that brings unchanged prices writes nothing.
- A full read of the table only happens in `backup:turso`, `verify:turso`, and when `lib/names.js` changes.

If Turso ever blocks queries for the month, the site shows errors until the next month; your data stays safe.
