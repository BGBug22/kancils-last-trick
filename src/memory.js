// Per-caller memory. Phone numbers are never stored: the key is an HMAC-SHA256
// of the number with a local secret salt, so the file alone cannot be reversed
// by hashing a list of phone numbers.
//
// Resilience (audit follow-up): a corrupt callers.json is moved aside to a
// backup name (never overwritten) and the server starts with empty memory; a
// failed save (full disk, unwritable DATA_DIR) only logs a warning. Memory
// problems must never stop the server answering or drop a call.

import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const EMPTY = () => ({
  calls: 0, crocWins: 0, kancilEscapes: 0, draws: 0, hangUps: 0,
  failedTricks: [], fellFor: [], lastEnding: null, lastTrick: null, lastSeen: null,
});

// Withheld caller IDs get no memory. The 266696687 ("ANONYMOUS") value is a common carrier
// convention; whether Twilio sends exactly this in setup.from is NOT verified yet (stage 3).
const ANON = new Set(['', 'anonymous', 'restricted', 'unknown', 'unavailable', '+266696687', '266696687']);

export class CallerMemory {
  constructor({ dir, salt, onWarn = (m) => console.warn(m) } = {}) {
    if (!dir) throw new Error('CallerMemory needs a data directory');
    this.dir = dir;
    this.onWarn = onWarn;
    try {
      mkdirSync(dir, { recursive: true });
    } catch (e) {
      this.onWarn(`caller memory directory ${dir} could not be created (${e.message}); memory is process-only until fixed`);
    }
    this.file = join(dir, 'callers.json');
    this.salt = salt ?? this._loadSalt();
    this.db = this._load();
  }

  _load() {
    if (!existsSync(this.file)) return { version: 1, callers: {} };
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
        || !parsed.callers || typeof parsed.callers !== 'object' || Array.isArray(parsed.callers)) {
        throw new Error('unexpected shape');
      }
      return parsed;
    } catch (e) {
      // Move the corrupt file aside untouched so it can be inspected or
      // recovered by hand; start empty rather than refuse to start.
      const backup = `${this.file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`;
      try {
        renameSync(this.file, backup);
        this.onWarn(`callers.json unreadable (${e.message}); moved to ${backup} and starting with empty caller memory`);
      } catch (moveErr) {
        // Could not move it: never overwrite the corrupt file either.
        this._saveBlocked = true;
        this.onWarn(`callers.json unreadable (${e.message}) and could not be moved aside (${moveErr.message}); starting with empty caller memory and not overwriting it`);
      }
      return { version: 1, callers: {} };
    }
  }

  _loadSalt() {
    const f = join(this.dir, 'salt');
    try {
      if (existsSync(f)) return readFileSync(f, 'utf8').trim();
      const s = randomBytes(32).toString('hex');
      writeFileSync(f, s, { mode: 0o600 });
      try { chmodSync(f, 0o600); } catch { /* best effort */ }
      return s;
    } catch (e) {
      this.onWarn(`caller memory salt could not be loaded or saved (${e.message}); using a temporary salt, memory will not match after restart`);
      return randomBytes(32).toString('hex');
    }
  }

  /** @returns {string|null} null for withheld / anonymous numbers (they get no memory). */
  keyFor(from) {
    const n = String(from ?? '').trim().toLowerCase();
    if (ANON.has(n)) return null;
    return createHmac('sha256', this.salt).update(n).digest('hex');
  }

  get(from) {
    const k = this.keyFor(from);
    const rec = k ? this.db.callers[k] : null;
    return rec ? structuredClone(rec) : EMPTY();
  }

  /** Persist the outcome of one call. Returns the updated record. */
  recordCall(from, result, nowIso = new Date().toISOString()) {
    const k = this.keyFor(from);
    if (!k) return EMPTY();
    const rec = this.db.callers[k] ?? EMPTY();
    rec.calls += 1;
    if (result.ending === 'crocodile_wins') rec.crocWins += 1;
    else if (result.ending === 'kancil_escaped') rec.kancilEscapes += 1;
    else if (result.ending === 'time_up') rec.draws += 1;
    else rec.hangUps += 1;
    for (const id of result.failedTricks ?? []) if (!rec.failedTricks.includes(id)) rec.failedTricks.push(id);
    if (result.fellFor && !rec.fellFor.includes(result.fellFor)) rec.fellFor.push(result.fellFor);
    rec.lastEnding = result.ending;
    rec.lastTrick = result.lastTrick ?? null; // the story that was on the table when the call ended
    rec.lastSeen = nowIso;
    this.db.callers[k] = rec;
    this._save();
    return structuredClone(rec);
  }

  _save() {
    if (this._saveBlocked) {
      this.onWarn('callers.json could not be saved (corrupt original still in place); caller memory is process-only until it is moved by hand');
      return;
    }
    try {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.db, null, 2), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch (e) {
      // Full disk / unwritable DATA_DIR: warn, keep serving, keep the call.
      this.onWarn(`callers.json could not be saved (${e.message}); caller memory is process-only until fixed`);
    }
  }
}
