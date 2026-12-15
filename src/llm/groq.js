// Streaming adapter for Groq's OpenAI-compatible chat completions API.
import { groqAuthorization } from './credential.js';

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
// Groq sits behind Cloudflare, which rejects requests without a browser-like User-Agent (HTTP 403, code 1010).
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class RateLimitError extends Error {
  constructor(msg) { super(msg); this.name = 'RateLimitError'; this.status = 429; }
}

export class GroqLLM {
  /**
   * @param {object} o
   * @param {string} o.model
   * @param {object} [o.extraBody] provider-specific body fields (for example reasoning controls)
   */
  constructor({ model, maxTokens = 160, temperature = 0.8, extraBody = {}, firstTokenTimeoutMs = 6000 } = {}) {
    if (!model) throw new Error('GroqLLM needs a model id');
    this.name = `groq:${model}`;
    this.model = model;
    this.maxTokens = maxTokens;
    this.temperature = temperature;
    this.extraBody = extraBody;
    this.firstTokenTimeoutMs = firstTokenTimeoutMs;
    this.rateLimited = false;
    this.lastTiming = null;
  }

  async *stream({ messages, signal }) {
    if (this.rateLimited) throw new RateLimitError('Groq rate limit was hit earlier; not calling again');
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
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal: ctl.signal,
        headers: {
          Authorization: await groqAuthorization(),
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'User-Agent': UA,
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: true,
          max_tokens: this.maxTokens,
          temperature: this.temperature,
          ...this.extraBody,
        }),
      });
      if (res.status === 429) {
        this.rateLimited = true;
        throw new RateLimitError(`Groq HTTP 429: ${(await res.text()).slice(0, 200)}`);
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
          try { delta = JSON.parse(data).choices?.[0]?.delta?.content; } catch { continue; }
          if (typeof delta === 'string' && delta.length) {
            if (timing.firstTokenMs === null) { timing.firstTokenMs = performance.now() - t0; clearTimeout(watchdog); }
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
