// Streaming adapter for Groq's OpenAI-compatible chat completions API.
import { groqAuthorization } from './credential.js';

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
// Groq sits behind Cloudflare, which rejects requests without a browser-like User-Agent (HTTP 403, code 1010).
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class RateLimitError extends Error {
  constructor(msg, retryAfterMs = null) {
    super(msg); this.name = 'RateLimitError'; this.status = 429; this.retryAfterMs = retryAfterMs;
  }
}

/** Retry-After is either delay-seconds or an HTTP date; null when absent/invalid. */
export function parseRetryAfterMs(value, nowMs = Date.now()) {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return Math.round(secs * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}

export class GroqLLM {
  /**
   * @param {object} o
   * @param {string} o.model
   * @param {object} [o.extraBody] provider-specific body fields (for example reasoning controls)
   */
  constructor({ model, models, maxTokens = 160, temperature = 0.8, extraBody = {}, firstTokenTimeoutMs = 6000, fetchImpl, now = Date.now, defaultCooldownMs = 60_000, authorizationImpl = groqAuthorization } = {}) {
    if (!model && !models?.length) throw new Error('GroqLLM needs a model id');
    // Free-tier limits are per model, so a 429 on the primary falls through
    // to the next model instead of silencing Kancil mid-call.
    this.models = models?.length ? [...models] : [model];
    this.name = `groq:${this.models.join('>')}`;
    this.model = this.models[0];
    this.fetchImpl = fetchImpl ?? fetch;
    // Per-model cooldown expiry (ms epoch). A 429 parks a model only until
    // Retry-After (or the default cooldown), never for the process lifetime.
    this.cooldownUntil = new Map();
    this.now = now;
    this.defaultCooldownMs = defaultCooldownMs;
    this.authorizationImpl = authorizationImpl;
    this.maxTokens = maxTokens;
    this.temperature = temperature;
    this.extraBody = extraBody;
    this.firstTokenTimeoutMs = firstTokenTimeoutMs;
    this.lastTiming = null;
  }

  /** `info` is optional; it is filled with { model, finishReason, limits } while streaming. */
  async *stream({ messages, signal, info = {}, temperature }) {
    let lastErr = null;
    for (const model of this.models) {
      const until = this.cooldownUntil.get(model);
      if (until !== undefined && until > this.now()) continue;
      if (until !== undefined) this.cooldownUntil.delete(model);
      let yielded = false;
      try {
        for await (const delta of this.streamModel(model, { messages, signal, info, temperature })) { yielded = true; yield delta; }
        return;
      } catch (err) {
        if (yielded || signal?.aborted) throw err;
        lastErr = err;
        if (err instanceof RateLimitError) this.cooldownUntil.set(model, this.now() + (err.retryAfterMs ?? this.defaultCooldownMs));
      }
    }
    throw lastErr ?? new RateLimitError('All Groq models are rate limited');
  }

  async *streamModel(model, { messages, signal, info = {}, temperature = this.temperature }) {
    const ctl = new AbortController();
    const onAbort = () => ctl.abort(signal.reason);
    if (signal) {
      if (signal.aborted) return;
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const t0 = performance.now();
    const timing = { firstTokenMs: null, totalMs: null, chars: 0 };
    this.lastTiming = timing;
    const watchdog = setTimeout(() => ctl.abort(new Error(`no first token within ${this.firstTokenTimeoutMs} ms`)), this.firstTokenTimeoutMs);
    try {
      const res = await this.fetchImpl(ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal: ctl.signal,
        headers: {
          Authorization: await this.authorizationImpl(),
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'User-Agent': UA,
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          max_tokens: this.maxTokens,
          temperature,
          // Hidden reasoning counts against max_tokens: with 400 a live reply stopped mid-sentence (23 Dec 2026).
          ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low', max_tokens: 1000 } : this.extraBody),
        }),
      });
      const header = (name) => res.headers?.get?.(`x-ratelimit-${name}`) ?? null;
      info.limits = { model, requestsPerDay: header('limit-requests'), requestsLeft: header('remaining-requests'), tokensPerMinute: header('limit-tokens') };
      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), this.now());
        throw new RateLimitError(`Groq HTTP 429 (${model}): ${(await res.text()).slice(0, 200)}`, retryAfterMs);
      }
      if (!res.ok) throw new Error(`Groq HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);

      const decoder = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') { timing.totalMs = performance.now() - t0; return; }
          let delta;
          try {
            const choice = JSON.parse(data).choices?.[0];
            delta = choice?.delta?.content;
            if (choice?.finish_reason) { timing.finishReason = choice.finish_reason; info.finishReason = choice.finish_reason; }
          } catch { continue; }
          if (typeof delta === 'string' && delta.length) {
            if (timing.firstTokenMs === null) { timing.firstTokenMs = performance.now() - t0; info.model = model; clearTimeout(watchdog); }
            timing.chars += delta.length;
            yield delta;
          }
        }
      }
      timing.totalMs = performance.now() - t0;
    } finally {
      clearTimeout(watchdog);
      signal?.removeEventListener('abort', onAbort);
      if (timing.totalMs === null) timing.totalMs = performance.now() - t0;
    }
  }
}
