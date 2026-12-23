import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const html = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'uji.html'),
  'utf8',
);
// Run the page's own main script (last <script> block) against a fake DOM,
// so behaviour is proven by execution, not by searching the file text.
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const mainScript = scripts[scripts.length - 1];

class El {
  constructor(id) {
    this.id = id; this.textContent = ''; this.innerHTML = '';
    this.style = {}; this.disabled = false; this.onclick = null;
    this.listeners = {};
  }
  addEventListener(ev, fn) { (this.listeners[ev] ??= []).push(fn); }
  click() {
    if (this.disabled) return; // browsers do not fire clicks on disabled buttons
    if (this.onclick) this.onclick();
    for (const fn of this.listeners.click ?? []) fn();
  }
}

async function loadPage(search = '') {
  const els = {};
  for (const id of ['status','panggil','putus','coba-lagi','lang-id','lang-en','judul','intro','catatan']) els[id] = new El(id);
  const connectParams = [];
  const calls = [];
  class FakeCall {
    constructor() { this.handlers = {}; }
    on(ev, fn) { this.handlers[ev] = fn; }
    disconnect() { this.handlers.disconnect?.(); }
  }
  class FakeDevice {
    constructor() { this.handlers = {}; }
    on(ev, fn) { this.handlers[ev] = fn; }
    async register() {}
    async connect(opts) {
      connectParams.push(opts.params.lang);
      const call = new FakeCall(); calls.push(call); return call;
    }
    destroy() {}
    updateToken() {}
  }
  const sandbox = {
    console, URLSearchParams, setTimeout, clearTimeout,
    location: { pathname: '/uji/test-token', search },
    document: {
      getElementById: (id) => (els[id] ??= new El(id)),
      documentElement: { lang: '', dataset: {}, style: { setProperty() {} } },
      write() {},
    },
    fetch: async (url) => url === '/health'
      ? { ok: true, json: async () => ({ ok: true }) }
      : { ok: true, json: async () => ({ token: 'fake-token' }) },
    localStorage: { getItem: () => null, setItem: () => {} },
    crypto: { getRandomValues: (arr) => arr.fill(7) },
    Twilio: { Device: FakeDevice },
  };
  vm.createContext(sandbox);
  vm.runInContext(mainScript, sandbox);
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
  await flush(); // /health resolves, call button enabled
  return { els, connectParams, calls, flush };
}

test('uji lang: open page, call immediately = en (English default for judges)', async () => {
  const p = await loadPage('');
  p.els.panggil.click(); await p.flush();
  assert.deepEqual(p.connectParams, ['en']);
});

test('uji lang: press Indonesia before first call, call = id', async () => {
  const p = await loadPage('');
  p.els['lang-id'].click();
  p.els.panggil.click(); await p.flush();
  assert.deepEqual(p.connectParams, ['id']);
});

test('uji lang: call, hang up, switch language, call again = new language', async () => {
  const p = await loadPage('');
  p.els.panggil.click(); await p.flush();
  p.calls[0].disconnect(); await p.flush();
  p.els['lang-id'].click();
  p.els.panggil.click(); await p.flush();
  assert.deepEqual(p.connectParams, ['en', 'id']);
});

test('uji lang: ?lang=id opens Indonesian, press English, call = en', async () => {
  const p = await loadPage('?lang=id');
  p.els['lang-en'].click();
  p.els.panggil.click(); await p.flush();
  assert.deepEqual(p.connectParams, ['en']);
});

test('uji lang: language buttons locked during a call', async () => {
  const p = await loadPage('');
  p.els.panggil.click(); await p.flush();
  assert.equal(p.els['lang-id'].disabled, true);
  assert.equal(p.els['lang-en'].disabled, true);
  p.els['lang-id'].click(); // must not change language mid-call
  p.calls[0].disconnect(); await p.flush();
  assert.equal(p.els['lang-id'].disabled, false);
  p.els.panggil.click(); await p.flush();
  assert.deepEqual(p.connectParams, ['en', 'en']);
});
