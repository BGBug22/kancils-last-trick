import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';

export const tmpDir = () => mkdtempSync(join(tmpdir(), 'kancil-test-'));

export async function mockServer({ llm = new MockLLM({ chunkDelayMs: 2 }), dataDir = tmpDir(), config = {} } = {}) {
  const logs = [];
  const srv = await startServer({
    port: 0,
    llm,
    dataDir,
    config: { endDelayMsPerChar: 0, ...config },
    // Production allows 3 concurrent calls; tests run calls back-to-back on
    // loopback and must not trip the balance guards. Guard behaviour itself
    // is covered in test/security.test.js with production limits.
    guards: { maxConcurrent: 4, maxPerCallerPerHour: 1000, maxGlobalPerHour: 1000, maxGlobalPerDay: 1000 },
    log: (event, data) => logs.push({ event, ...data }),
  });
  return { ...srv, url: `ws://127.0.0.1:${srv.port}/ws`, logs, dataDir };
}

export const kancilLines = (r) => r.transcript.filter((e) => e.who === 'kancil').map((e) => e.text.replace(/^\[[a-z]+\] /, ''));

/**
 * The call page's own script against a pretend document, clock, line and server. `hear(ms, input, output)` is what
 * the SDK reports about both voices (input: a number, or a function of the reading's number), `server(word)` what our
 * server passes on from Twilio (src/turns.js), `voice` the audio element that the SDK plays Kancil through. The browser's
 * own ears hear the input as a voice, unless `sound(hz)` says what the microphone picks up at that pitch, in dB.
 */
export async function page({ scores = [], search = '', feed = true, deaf = false, ears = true } = {}) {
  const els = {}; const props = {}; let now = 1_000_000; let line = null; let asked = 0; const feeds = []; const told = [];
  class El { constructor() { this.textContent = ''; this.innerHTML = ''; this.style = {}; this.listeners = {}; } addEventListener(e, f) { (this.listeners[e] ??= []).push(f); } click() { if (!this.disabled) { this.onclick?.(); this.listeners.click?.forEach((f) => f()); } } }
  const $ = (id) => (els[id] ??= new El());
  const root = { lang: '', dataset: {}, style: { setProperty: (k, v) => { props[k] = Number(v); } } };
  class Device { on() {} async register() {} destroy() {} updateToken() {} async connect() { const h = {}; line = { on: (e, f) => { h[e] = f; }, emit: (e, ...a) => h[e]?.(...a), disconnect: () => h.disconnect(), getLocalStream: () => 'his microphone' }; return line; } }
  let heard = 0; const asVoice = (hz) => (hz > 90 && hz < 500 ? heard * 1.92 * 40 - 60 - 10 * Math.log10(18) : -110);
  class AudioContext {
    constructor() { this.sampleRate = 48000; this.state = 'running'; p.ctx = this; }

    createAnalyser() { return { frequencyBinCount: 1024, getFloatFrequencyData: (a) => { for (let i = 0; i < a.length; i += 1) a[i] = (p.sound ?? asVoice)(i * 48000 / 2048); } }; }

    createMediaStreamSource(stream) { p.listensTo = stream; return { connect() {} }; }

    close() { this.state = 'closed'; }
  }
  class HTMLMediaElement { constructor(srcObject) { this.srcObject = srcObject; this.volume = 1; } play() { this.playing = true; } }
  const p = {};
  const sandbox = { ...(ears && { AudioContext }), console, URLSearchParams, HTMLMediaElement, clearTimeout, setTimeout: (f) => setImmediate(f), Date: { now: () => now }, location: { pathname: '/uji/kunci', search },
    document: { getElementById: $, documentElement: root, write() {} }, localStorage: { getItem: () => 'juri_0123456789abcdef', setItem() {} }, crypto: { getRandomValues: (a) => a.fill(7) }, Twilio: { Device },
    ...(feed ? { EventSource: class { constructor(url) { this.url = url; this.open = true; feeds.push(this); } close() { this.open = false; } } } : {}),
    fetch: async (url, o) => {
      if (o?.method === 'POST') { told.push({ at: now, url }); if (deaf) throw new Error('no connection'); return { ok: true }; }
      if (!url.includes('/score')) return { ok: true, json: async () => ({ token: 't' }) };
      const card = scores[Math.min(asked++, scores.length - 1)];
      if (!card) throw new Error('no connection');
      return { ok: true, json: async () => card };
    } };
  const html = readFileSync(join(import.meta.dirname, '..', 'public', 'uji.html'), 'utf8');
  vm.runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1], sandbox);
  const flush = async () => { for (let i = 0; i < 30; i += 1) await new Promise((r) => { setImmediate(r); }); };
  await flush();
  const hear = (ms, input, output) => { for (let i = 0; i < ms / 50; i += 1) { now += 50; heard = typeof input === 'function' ? input(i) : input; line.emit('volume', heard, output); } return root.dataset.s; };
  const server = (...words) => { for (const data of words) feeds.at(-1).onmessage({ data }); };
  const call = async () => { $('panggil').click(); await flush(); p.voice = new HTMLMediaElement({}); p.ringing = new HTMLMediaElement(null); p.voice.play(); p.ringing.play(); line.emit('accept'); };
  return Object.assign(p, { $, props, root, flush, hear, server, feeds, told, line: () => line, call });
}
