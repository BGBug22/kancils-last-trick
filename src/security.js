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
 * - at most `maxConcurrent` calls at once (default 1),
 * - at most `maxPerCallerPerHour` call starts per caller key per rolling hour,
 * - at most `maxGlobalPerHour` call starts across ALL callers per rolling
 *   hour (default 20), so rotating browser identities cannot dodge the cap,
 * - a kill switch that refuses every new call.
 * Max call duration is enforced by the server with a timer (see server.js).
 */
export class CallLimiter {
  constructor({ maxConcurrent = 1, maxPerCallerPerHour = 6, maxGlobalPerHour = 20, windowMs = 3_600_000, now = Date.now } = {}) {
    this.maxConcurrent = maxConcurrent;
    this.maxPerCallerPerHour = maxPerCallerPerHour;
    this.maxGlobalPerHour = maxGlobalPerHour;
    this.windowMs = windowMs;
    this.now = now;
    this.active = 0;
    this.starts = new Map(); // callerKey -> [timestamps]
    this.globalStarts = []; // [timestamps] across every caller
    this.killed = false;
  }

  setKillSwitch(on) { this.killed = Boolean(on); }

  /**
   * Hourly cap per caller identity (the setup message's `from`), checked when
   * the call identifies itself. Relay connections arrive from Twilio's IPs,
   * so keying this on the socket address would punish every caller together.
   */
  checkHourly(callerKey = 'unknown') {
    if (this.killed) return { ok: false, reason: 'kill_switch' };
    const t = this.now();
    const recent = (this.starts.get(callerKey) ?? []).filter((ts) => t - ts < this.windowMs);
    if (recent.length >= this.maxPerCallerPerHour) {
      this.starts.set(callerKey, recent);
      return { ok: false, reason: 'hourly_limit' };
    }
    this.globalStarts = this.globalStarts.filter((ts) => t - ts < this.windowMs);
    if (this.globalStarts.length >= this.maxGlobalPerHour) {
      this.starts.set(callerKey, recent);
      return { ok: false, reason: 'global_hourly_limit' };
    }
    recent.push(t);
    this.starts.set(callerKey, recent);
    this.globalStarts.push(t);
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
