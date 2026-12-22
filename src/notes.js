// Call notes: what speech-to-text heard and what Kancil answered, so a test call can be checked afterwards.
// They are only ever served behind DEBUG_TOKEN and hold no phone number (see memory.js for the hashed key).
//
// By default they live in memory, which is empty again every time the host puts the server to sleep.
// KEEP_NOTES_DAYS=n also keeps them in DATA_DIR for n days. Without it, a file left over from an earlier
// setting is deleted at the next start: switching it off really forgets what callers said.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';

const DAY_MS = 86_400_000;
const MAX_IN_MEMORY = 200;
const MAX_KEPT = 2000;

export class CallNotes {
  constructor({ dir, keepDays = 0, now = Date.now, onWarn = () => {} } = {}) {
    this.now = now;
    this.onWarn = onWarn;
    this.keepMs = keepDays > 0 ? keepDays * DAY_MS : 0;
    this.max = this.keepMs ? MAX_KEPT : MAX_IN_MEMORY;
    this.file = dir ? join(dir, 'call-notes.jsonl') : null;
    this.events = [];
    this.writing = Promise.resolve();
    if (!this.file) return;
    try {
      if (this.keepMs) { mkdirSync(dir, { recursive: true }); this._load(); }
      else if (existsSync(this.file)) rmSync(this.file);
    } catch (e) {
      this.onWarn(`call notes could not be prepared (${e.message}); this process keeps them in memory only`);
    }
  }

  _fresh(e) { return !this.keepMs || this.now() - Date.parse(e.t) <= this.keepMs; }

  _load() {
    if (!existsSync(this.file)) return;
    const lines = readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
    const all = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } });
    this.events = all.filter((e) => e && typeof e.event === 'string' && this._fresh(e)).slice(-this.max);
    if (this.events.length !== lines.length) {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, this.events.map((e) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 });
      renameSync(tmp, this.file);
    }
  }

  /** Never throws and never waits: a full disk must not cost a caller a single word. */
  add(event, data = {}) {
    const entry = { t: new Date(this.now()).toISOString(), event, ...data };
    this.events.push(entry);
    if (this.events.length > this.max) this.events.splice(0, this.events.length - this.max);
    if (!this.keepMs || !this.file) return;
    const line = `${JSON.stringify(entry)}\n`;
    this.writing = this.writing.then(() => appendFile(this.file, line, { mode: 0o600 })).catch((e) => {
      if (this.warned) return;
      this.warned = true;
      this.onWarn(`call notes could not be saved (${e.message}); this process keeps them in memory only`);
    });
  }

  list() { return this.events.filter((e) => this._fresh(e)); }
}
