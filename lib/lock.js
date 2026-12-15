// Makes sure only one copy of the app uses data/ at a time.
// Two copies would both download prices and write to the same database at once.
//
// data/app.lock holds the process id of the running copy, and the running copy touches it every
// 30 seconds. A lock left behind by a copy that crashed or was killed is noticed (that process no
// longer exists, or the file was not touched for 2 minutes) and taken over.

import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, utimesSync, writeSync } from 'node:fs';
import path from 'node:path';

const LOCK_FILE = path.resolve('data', 'app.lock');
const HEARTBEAT_MS = 30_000;
const STALE_MS = 120_000; // also covers a process id that Windows gave to another program

const isRunning = (pid) => {
  try {
    process.kill(pid, 0); // signal 0 only checks that the process exists
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // exists, but belongs to another user
  }
};

/** Takes the lock or stops the app with a clear message. */
export function acquireLock() {
  mkdirSync(path.dirname(LOCK_FILE), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(LOCK_FILE, 'wx'); // fails if the file already exists
      writeSync(fd, String(process.pid));
      closeSync(fd);
      const release = () => {
        try { if (readFileSync(LOCK_FILE, 'utf8').trim() === String(process.pid)) rmSync(LOCK_FILE); } catch { /* already gone */ }
      };
      process.on('exit', release);
      setInterval(() => { try { const t = new Date(); utimesSync(LOCK_FILE, t, t); } catch { /* recreated on next start */ } }, HEARTBEAT_MS).unref();
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0));
      return;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const pid = Number(readFileSync(LOCK_FILE, 'utf8').trim());
      let age = Infinity;
      try { age = Date.now() - statSync(LOCK_FILE).mtimeMs; } catch { /* removed meanwhile */ }
      if (pid && pid !== process.pid && isRunning(pid) && age < STALE_MS) {
        console.error(`\n[lock] Another copy of Surat Mandi Rates is already running (process ${pid}) and using the data/ folder.`);
        console.error('[lock] Stop that copy first, or open the one that is running. Only one copy may run at a time.\n');
        process.exit(1);
      }
      console.warn(`[lock] removing a lock left by a copy that is no longer running (process ${pid || '?'})`);
      rmSync(LOCK_FILE, { force: true });
    }
  }
  throw new Error('could not create data/app.lock');
}
