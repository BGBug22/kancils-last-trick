// Server guards (Stage 2, step A): Twilio webhook signature validation, the
// secret WebSocket path token, and call limits. Pure functions + a small
// limiter class so every guard is unit-testable without a network.
//
// Signature algorithm per Twilio's official docs ("Secure your webhooks"):
// HMAC-SHA1 keyed with the account Auth Token over the full webhook URL
// followed by each POST parameter name+value, parameters sorted by name,
// digest base64-encoded, compared with the X-Twilio-Signature header.
// https://www.twilio.com/docs/usage/security#validating-requests
import { createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};

/** Expected X-Twilio-Signature for a POST webhook. Exported for tests. */
export function twilioSignature(authToken, url, params = {}) {
  let data = String(url);
  for (const key of Object.keys(params).sort()) data += key + String(params[key] ?? '');
  return createHmac('sha1', String(authToken)).update(data, 'utf8').digest('base64');
}

/** True only when the header matches the signature computed from our Auth Token. */
export function validateTwilioSignature({ authToken, url, params = {}, signature }) {
  if (!authToken || !url || !signature) return false;
  return safeEqual(twilioSignature(authToken, url, params), signature);
}

/** Constant-time check of the secret path token (WebSocket + test page). */
export function tokenMatches(expected, given) {
  if (!expected) return false; // no token configured = nothing is allowed in
  return safeEqual(expected, given);
}

/**
 * Call limits that protect the $25 balance:
 * - at most `maxConcurrent` calls at once (default 3),
 * - at most `maxPerCallerPerHour` call starts per caller key per rolling hour,
 * - at most `maxGlobalPerHour` call starts across ALL callers per rolling
 *   hour (default 20), so rotating browser identities cannot dodge the cap,
 * - at most `maxGlobalPerDay` call starts across ALL callers per rolling
 *   24 hours (default 25),
 * - a kill switch that refuses every new call.
 * Max call duration is enforced by the server with a timer (see server.js).
 */
export class CallLimiter {
  constructor({ maxConcurrent = 3, maxPerCallerPerHour = 6, maxGlobalPerHour = 20, maxGlobalPerDay = 25, windowMs = 3_600_000, dayWindowMs = 24 * 3_600_000, now = Date.now, dailyFile = null, onWarn = (m) => console.warn(m) } = {}) {
    this.maxConcurrent = maxConcurrent;
    this.maxPerCallerPerHour = maxPerCallerPerHour;
    this.maxGlobalPerHour = maxGlobalPerHour;
    this.maxGlobalPerDay = maxGlobalPerDay;
    this.windowMs = windowMs;
    this.dayWindowMs = dayWindowMs;
    this.now = now;
    this.active = 0;
    this.starts = new Map(); // callerKey -> [timestamps]
    this.globalStarts = []; // [timestamps] across every caller, rolling hour
    // Rolling-24h start timestamps, persisted (timestamps only, never caller
    // ids) so a restart cannot reset the daily cap and reopen the balance.
    this.dailyFile = dailyFile;
    this.onWarn = onWarn;
    this.dailyStarts = this._loadDaily();
    this.killed = false;
  }

  _loadDaily() {
    if (!this.dailyFile) return [];
    try {
      if (!existsSync(this.dailyFile)) {
        this.onWarn(`call-limit history ${this.dailyFile} missing; starting with an empty 24h history`);
        return [];
      }
      const parsed = JSON.parse(readFileSync(this.dailyFile, 'utf8'));
      const stamps = Array.isArray(parsed) ? parsed : parsed?.starts;
      if (!Array.isArray(stamps) || stamps.some((s) => typeof s !== 'number' || !Number.isFinite(s))) {
        throw new Error('unexpected shape');
      }
      return this._recent(stamps, this.now(), this.dayWindowMs);
    } catch (e) {
      // A corrupt history must never stop the server answering calls.
      this.onWarn(`call-limit history ${this.dailyFile} unreadable (${e.message}); starting with an empty 24h history`);
      return [];
    }
  }

  _saveDaily() {
    if (!this.dailyFile) return;
    try {
      mkdirSync(dirname(this.dailyFile), { recursive: true });
      const tmp = `${this.dailyFile}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, starts: this.dailyStarts }), { mode: 0o600 });
      renameSync(tmp, this.dailyFile);
    } catch (e) {
      this.onWarn(`call-limit history ${this.dailyFile} could not be saved (${e.message}); daily cap is memory-only until fixed`);
    }
  }

  setKillSwitch(on) { this.killed = Boolean(on); }

  _recent(list, t, windowMs) { return list.filter((ts) => t - ts < windowMs); }

  /**
   * Check every limit WITHOUT consuming quota. The /twiml webhook peeks
   * before opening the relay so a refused caller hears a spoken message;
   * the start is recorded once, when the WebSocket setup identifies itself.
   */
  peek(callerKey = 'unknown') {
    if (this.killed) return { ok: false, reason: 'kill_switch' };
    if (this.active >= this.maxConcurrent) return { ok: false, reason: 'concurrent_limit' };
    const t = this.now();
    if (this._recent(this.starts.get(callerKey) ?? [], t, this.windowMs).length >= this.maxPerCallerPerHour) {
      return { ok: false, reason: 'hourly_limit' };
    }
    if (this._recent(this.globalStarts, t, this.windowMs).length >= this.maxGlobalPerHour) {
      return { ok: false, reason: 'global_hourly_limit' };
    }
    if (this._recent(this.dailyStarts, t, this.dayWindowMs).length >= this.maxGlobalPerDay) {
      return { ok: false, reason: 'daily_limit' };
    }
    return { ok: true };
  }

  /**
   * Record one call start against the per-caller hourly, global hourly and
   * global daily caps, checked when the call identifies itself. Relay
   * connections arrive from Twilio's IPs, so keying this on the socket
   * address would punish every caller together.
   */
  checkHourly(callerKey = 'unknown') {
    if (this.killed) return { ok: false, reason: 'kill_switch' };
    const t = this.now();
    const recent = this._recent(this.starts.get(callerKey) ?? [], t, this.windowMs);
    this.starts.set(callerKey, recent);
    if (recent.length >= this.maxPerCallerPerHour) return { ok: false, reason: 'hourly_limit' };
    this.globalStarts = this._recent(this.globalStarts, t, this.windowMs);
    if (this.globalStarts.length >= this.maxGlobalPerHour) return { ok: false, reason: 'global_hourly_limit' };
    this.dailyStarts = this._recent(this.dailyStarts, t, this.dayWindowMs);
    if (this.dailyStarts.length >= this.maxGlobalPerDay) return { ok: false, reason: 'daily_limit' };
    recent.push(t);
    this.globalStarts.push(t);
    this.dailyStarts.push(t);
    this._saveDaily();
    return { ok: true };
  }

  /** Concurrent-call slot, taken at upgrade time before identity is known. */
  tryAcquire() {
    if (this.killed) return { ok: false, reason: 'kill_switch' };
    if (this.active >= this.maxConcurrent) return { ok: false, reason: 'concurrent_limit' };
    this.active += 1;
    let released = false;
    return {
      ok: true,
      release: () => { if (!released) { released = true; this.active = Math.max(0, this.active - 1); } },
    };
  }
}
