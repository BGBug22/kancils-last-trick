// Per-caller memory. Phone numbers are never stored: the key is an HMAC-SHA256
// of the number with a local secret salt, so the file alone cannot be reversed
// by hashing a list of phone numbers.

import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const EMPTY = () => ({
  calls: 0, crocWins: 0, kancilEscapes: 0, draws: 0, hangUps: 0,
  failedTricks: [], fellFor: [], lastEnding: null, lastSeen: null,
});

// Withheld caller IDs get no memory. The 266696687 ("ANONYMOUS") value is a common carrier
// convention; whether Twilio sends exactly this in setup.from is NOT verified yet (stage 3).
const ANON = new Set(['', 'anonymous', 'restricted', 'unknown', 'unavailable', '+266696687', '266696687']);

export class CallerMemory {
  constructor({ dir, salt } = {}) {
    if (!dir) throw new Error('CallerMemory needs a data directory');
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, 'callers.json');
    this.salt = salt ?? this._loadSalt();
    this.db = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : { version: 1, callers: {} };
  }

  _loadSalt() {
    const f = join(this.dir, 'salt');
    if (existsSync(f)) return readFileSync(f, 'utf8').trim();
    const s = randomBytes(32).toString('hex');
    writeFileSync(f, s, { mode: 0o600 });
    try { chmodSync(f, 0o600); } catch { /* best effort */ }
    return s;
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
    rec.lastSeen = nowIso;
    this.db.callers[k] = rec;
    this._save();
    return structuredClone(rec);
  }

  _save() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
}
