// Makes a backup right now.
//
//   npm run backup          local database: copy in data/backups/ (replaces today's), plus BACKUP_COPY_DIR
//   npm run backup:turso    Turso database: downloads a full copy to turso-backups/mandi-YYYY-MM-DD.db on this PC
//                           (reads every row once: about 385,000 of Turso's 500 million free monthly reads)
//
// Safe while the app is running: the copy is a consistent snapshot.
// To put a Turso backup back: npm run import:turso -- turso-backups/mandi-YYYY-MM-DD.db --force

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { openDatabase, dailyBackup, setBackupCopyDir, backupInfo, SCHEMA } from '../lib/db.js';

const { TURSO_DATABASE_URL: url = '', TURSO_AUTH_TOKEN: authToken = '' } = process.env;
const todayIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

if (/^(libsql|https?|wss?):/.test(url)) {
  await backupTurso();
} else {
  await backupLocal();
}

async function backupLocal() {
  if (!existsSync(path.resolve('data', 'mandi.db'))) {
    console.error('No database yet (data/mandi.db). Start the app first.');
    process.exit(1);
  }
  const warning = setBackupCopyDir(process.env.BACKUP_COPY_DIR);
  if (warning) console.warn(`WARNING: ${warning}`);
  const db = await openDatabase();
  try {
    const name = await dailyBackup(db, { force: true });
    const info = backupInfo();
    console.log(`Backup saved: data/backups/${name} (${(info.bytes / 1e6).toFixed(1)} MB)`);
    console.log(info.secondCopyFolder ? `Second copy: ${path.join(info.secondCopyFolder, name)}` : 'No second copy (BACKUP_COPY_DIR is not set).');
  } catch (err) {
    console.error(`Backup failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

async function backupTurso() {
  const dir = path.resolve('turso-backups');
  mkdirSync(dir, { recursive: true });
  const final = path.join(dir, `mandi-${todayIST()}.db`);
  const tmp = final + '.tmp';
  rmSync(tmp, { force: true });
  const src = await openDatabase({ url, authToken });
  const out = new DatabaseSync(tmp);
  out.exec(SCHEMA);
  for (const table of ['prices', 'retail_prices', 'meta', 'fetch_log']) {
    let n = 0;
    out.exec('BEGIN');
    for (let after = 0; ;) {
      const page = await src.all(`SELECT rowid AS rid, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT 20000`, [after]);
      if (!page.length) break;
      const cols = Object.keys(page[0]).filter((c) => c !== 'rid');
      const insert = out.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
      for (const r of page) insert.run(...cols.map((c) => r[c]));
      n += page.length;
      after = page.at(-1).rid;
      process.stdout.write(`\r  ${table}: ${n.toLocaleString('en-IN')} rows`);
    }
    out.exec('COMMIT');
    console.log(n ? '' : `  ${table}: empty`);
  }
  const { quick_check } = out.prepare('PRAGMA quick_check').get();
  out.close();
  src.close();
  if (quick_check !== 'ok') {
    console.error(`Backup file check failed (${quick_check}); kept as ${tmp}`);
    process.exit(1);
  }
  renameSync(tmp, final);
  console.log(`Backup saved: ${final}`);
}
