// Audit #2: browser caller identity. Two browsers must not share memory or
// the per-caller hourly quota, and rotating IDs must not dodge a global cap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { mintVoiceToken } from '../src/voice-token.js';
import { CallLimiter } from '../src/security.js';
import { CallerMemory } from '../src/memory.js';
import { startServer, configFromEnv } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';

const ID_RE = /^juri_[0-9a-f]{16}$/;
const mint = (identity) => mintVoiceToken({
  accountSid: 'ACtest', apiKeySid: 'SKtest', apiKeySecret: 'secret-not-real',
  outgoingApplicationSid: 'APtest', identity,
});

test('identity: valid juri id kept; empty/invalid/very long replaced, never bagus-uji', () => {
  assert.equal(mint('juri_0123456789abcdef').identity, 'juri_0123456789abcdef');
  for (const bad of [undefined, '', 'bagus-uji', 'has-dash', 'has space', 'juri_xyz', 'x'.repeat(5000), 42, null]) {
    const { identity, token } = mint(bad);
    assert.match(identity, ID_RE, `bad identity ${String(bad).slice(0, 30)} must be replaced`);
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    assert.equal(payload.grants.identity, identity);
  }
  assert.notEqual(mint('').identity, mint('').identity, 'server replacements are random');
});

test('identity: two browsers = two memories and two hourly quotas', () => {
  const mem = new CallerMemory({ dir: mkdtempSync(join(tmpdir(), 'kancil-id-')), salt: 'test-salt' });
  mem.recordCall('client:juri_aaaaaaaaaaaaaaaa', { ending: 'kancil_escaped', failedTricks: [], fellFor: ['x'] });
  assert.equal(mem.get('client:juri_aaaaaaaaaaaaaaaa').calls, 1);
  assert.equal(mem.get('client:juri_bbbbbbbbbbbbbbbb').calls, 0, 'second browser has its own memory');

  const lim = new CallLimiter({ maxPerCallerPerHour: 2, maxGlobalPerHour: 20 });
  assert.ok(lim.checkHourly('client:juri_aaaaaaaaaaaaaaaa').ok);
  assert.ok(lim.checkHourly('client:juri_aaaaaaaaaaaaaaaa').ok);
  assert.equal(lim.checkHourly('client:juri_aaaaaaaaaaaaaaaa').ok, false);
  assert.ok(lim.checkHourly('client:juri_bbbbbbbbbbbbbbbb').ok, 'second browser has its own quota');
});

test('identity: rotating ids still stop at the global hourly cap (default 20, env-tunable)', () => {
  const lim = new CallLimiter({ maxPerCallerPerHour: 6, maxGlobalPerHour: 3 });
  for (let i = 0; i < 3; i++) assert.ok(lim.checkHourly(`client:juri_${String(i).padStart(16, '0')}`).ok);
  assert.deepEqual(
    lim.checkHourly('client:juri_9999999999999999'),
    { ok: false, reason: 'global_hourly_limit' },
  );
  // Default global cap is 20; env overrides it; concurrent default is 3 (audit #3).
  const dflt = new CallLimiter({});
  for (let i = 0; i < 20; i++) assert.ok(dflt.checkHourly(`c${i}`).ok);
  assert.equal(dflt.checkHourly('c20').ok, false);
  assert.equal(configFromEnv({}).maxGlobalPerHour, 20);
  assert.equal(configFromEnv({ MAX_GLOBAL_CALLS_PER_HOUR: '7' }).maxGlobalPerHour, 7);
  assert.equal(dflt.maxConcurrent, 3);
});

test('identity: server endpoint honours valid id, replaces invalid/long without error', async () => {
  const srv = await startServer({
    port: 0, host: '127.0.0.1', llm: new MockLLM(),
    dataDir: mkdtempSync(join(tmpdir(), 'kancil-id-')),
    guards: {
      pageToken: 'test-page-token', wsToken: 'test-ws-token', authToken: 'test-auth', publicBaseUrl: 'https://example.com',
      accountSid: 'ACtest', apiKeySid: 'SKtest', apiKeySecret: 'secret-not-real', twimlAppSid: 'APtest',
    },
    log: () => {},
  });
  try {
    const get = async (q) => {
      const r = await fetch(`http://127.0.0.1:${srv.port}/uji/test-page-token/voice-token${q}`);
      assert.equal(r.status, 200);
      return r.json();
    };
    assert.equal((await get('?identity=juri_0123456789abcdef')).identity, 'juri_0123456789abcdef');
    assert.match((await get('')).identity, ID_RE);
    assert.match((await get('?identity=' + 'x'.repeat(5000))).identity, ID_RE);
    assert.match((await get('?identity=bad%20id!')).identity, ID_RE);
  } finally { await srv.close(); }
});

// --- Page behaviour, executed against a fake DOM (same approach as uji-lang) ---
const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'uji.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const mainScript = scripts[scripts.length - 1];

class El {
  constructor(id) {
    this.id = id; this.textContent = ''; this.innerHTML = '';
    this.style = {}; this.disabled = false; this.onclick = null; this.listeners = {};
  }
  addEventListener(ev, fn) { (this.listeners[ev] ??= []).push(fn); }
  click() {
    if (this.disabled) return;
    if (this.onclick) this.onclick();
    for (const fn of this.listeners.click ?? []) fn();
  }
}

async function loadPage({ storage, serverIdentity } = {}) {
  const els = {};
  for (const id of ['status', 'panggil', 'putus', 'coba-lagi', 'lang-id', 'lang-en', 'judul', 'intro', 'catatan']) els[id] = new El(id);
  const tokenUrls = [];
  const devices = [];
  class FakeCall {
    constructor() { this.handlers = {}; }
    on(ev, fn) { this.handlers[ev] = fn; }
    disconnect() { this.handlers.disconnect?.(); }
  }
  class FakeDevice {
    constructor() { this.handlers = {}; this.updated = []; devices.push(this); }
    on(ev, fn) { this.handlers[ev] = fn; }
    async register() {}
    async connect() { return new FakeCall(); }
    destroy() {}
    updateToken(t) { this.updated.push(t); }
  }
  let seed = 0;
  const sandbox = {
    console, URLSearchParams, setTimeout, clearTimeout,
    location: { pathname: '/uji/test-token', search: '' },
    document: {
      getElementById: (id) => (els[id] ??= new El(id)),
      documentElement: { lang: '', dataset: {}, style: { setProperty() {} } }, write() {},
    },
    localStorage: storage,
    crypto: {
      getRandomValues: (arr) => { seed += 1; arr.fill(seed); return arr; },
    },
    fetch: async (url) => {
      if (url === '/health') return { ok: true, json: async () => ({ ok: true }) };
      if (!url.includes('/voice-token')) return { ok: true, json: async () => ({}) };
      tokenUrls.push(url);
      const asked = new URLSearchParams(url.split('?')[1] ?? '').get('identity');
      return { ok: true, json: async () => ({ token: 'fake-token', identity: serverIdentity ?? asked }) };
    },
    Twilio: { Device: FakeDevice },
  };
  vm.createContext(sandbox);
  vm.runInContext(mainScript, sandbox);
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
  await flush();
  const askedIds = () => tokenUrls.map((u) => new URLSearchParams(u.split('?')[1] ?? '').get('identity'));
  return { els, tokenUrls, askedIds, devices, flush };
}

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), _map: m };
};

test('page identity: random juri id from crypto, persisted; reload keeps id (and memory)', async () => {
  const storage = memStorage();
  const p1 = await loadPage({ storage });
  p1.els.panggil.click(); await p1.flush();
  const [id1] = p1.askedIds();
  assert.match(id1, ID_RE);
  assert.ok([...storage._map.values()].includes(id1), 'id stored in localStorage');

  const p2 = await loadPage({ storage }); // same browser, page reloaded
  p2.els.panggil.click(); await p2.flush();
  assert.equal(p2.askedIds()[0], id1, 'reload reuses the same id');

  const p3 = await loadPage({ storage: memStorage() }); // another browser
  p3.els.panggil.click(); await p3.flush();
  assert.match(p3.askedIds()[0], ID_RE);
  // (crypto stub is seeded per page load, so ids may coincide here; the
  // two-memory/two-quota proof above covers distinct real ids.)
});

test('page identity: storage denied = temporary id for the open page, no crash', async () => {
  const denied = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
  };
  const p = await loadPage({ storage: denied });
  p.els.panggil.click(); await p.flush();
  assert.match(p.askedIds()[0], ID_RE);
  // Token refresh mid-call must reuse the same id.
  p.devices[0].handlers.tokenWillExpire(); await p.flush();
  assert.equal(p.askedIds()[1], p.askedIds()[0]);
  assert.equal(p.devices[0].updated.length, 1);
});

test('page identity: server-replaced id is adopted so refresh keeps the same id', async () => {
  const storage = memStorage();
  const p = await loadPage({ storage, serverIdentity: 'juri_ffffffffffffffff' });
  p.els.panggil.click(); await p.flush();
  p.devices[0].handlers.tokenWillExpire(); await p.flush();
  assert.equal(p.askedIds()[1], 'juri_ffffffffffffffff');
  assert.ok([...storage._map.values()].includes('juri_ffffffffffffffff'));
});
