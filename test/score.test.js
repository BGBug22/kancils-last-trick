// The score card of the call page: which stories this browser has heard, and how the last call ended.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { scoreCard } from '../src/score.js';
import { CallerMemory } from '../src/memory.js';
import { TRICKS, LAST_TRICKS } from '../src/tricks.js';
import { startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { tmpDir } from './helpers.js';

const ID = 'juri_0123456789abcdef';
const html = readFileSync(join(import.meta.dirname, '..', 'public', 'uji.html'), 'utf8');

test('a story he has not heard stays nameless, and every heard one has its picture on the page', () => {
  const memory = new CallerMemory({ dir: tmpDir() });
  const none = scoreCard(memory.get('client:x'));
  assert.equal(none.calls, 0); assert.equal(none.last, null);
  assert.deepEqual(none.stories, Array(TRICKS.length + LAST_TRICKS.length).fill({ heard: null }));
  memory.recordCall('client:x', { ending: 'kancil_escaped', failedTricks: ['tree-root'], fellFor: 'falling-sky', lastTrick: 'falling-sky' });
  const one = scoreCard(memory.get('client:x'));
  assert.deepEqual(one.last, { ending: 'kancil_escaped', story: { en: 'The sky is falling', id: 'Langit mau runtuh' } });
  assert.deepEqual(one.stories.filter((s) => s.heard).map((s) => [s.id, s.heard]), [['tree-root', 'caught'], ['falling-sky', 'fooled']]);
  assert.equal(one.stories.filter((s) => s.id || s.name).length, 2);
  for (const t of [...TRICKS, ...LAST_TRICKS]) assert.ok(html.includes(`<symbol id="i-${t.id}"`), t.id);
  assert.match(html, /His eleven stories/); assert.equal(none.stories.length, 11);
});

test('GET /score: only behind the page token, and only this browser\'s own card', async () => {
  const dataDir = tmpDir();
  new CallerMemory({ dir: dataDir }).recordCall(`client:${ID}`, { ending: 'crocodile_wins', failedTricks: ['kings-gong'], lastTrick: 'kings-gong' });
  const s = await startServer({ port: 0, llm: new MockLLM(), dataDir, log: () => {}, guards: { pageToken: 'halaman-123456', wsToken: 'soket-123456', debugToken: 'rahasia-123456' } });
  try {
    const ask = (token, identity) => fetch(`http://127.0.0.1:${s.port}/uji/${token}/score?identity=${encodeURIComponent(identity)}`);
    const mine = await ask('halaman-123456', ID);
    assert.equal(mine.headers.get('cache-control'), 'no-store');
    assert.equal((await mine.json()).last.ending, 'crocodile_wins');
    for (const other of ['juri_ffffffffffffffff', '', 'client:' + ID, '../callers.json', '__proto__']) assert.equal((await (await ask('halaman-123456', other)).json()).calls, 0, other);
    for (const wrong of ['soket-123456', 'rahasia-123456', 'x']) assert.equal((await ask(wrong, ID)).status, 404);
  } finally { await s.close(); }
});

/** The page's own script against a pretend document, clock and line. */
async function page({ scores = [], search = '' } = {}) {
  const els = {}; const props = {}; let now = 1_000_000; let line = null; let asked = 0;
  class El { constructor() { this.textContent = ''; this.innerHTML = ''; this.style = {}; this.listeners = {}; } addEventListener(e, f) { (this.listeners[e] ??= []).push(f); } click() { if (!this.disabled) { this.onclick?.(); this.listeners.click?.forEach((f) => f()); } } }
  const $ = (id) => (els[id] ??= new El());
  const root = { lang: '', dataset: {}, style: { setProperty: (k, v) => { props[k] = Number(v); } } };
  class Device { on() {} async register() {} destroy() {} updateToken() {} async connect() { const h = {}; line = { on: (e, f) => { h[e] = f; }, emit: (e, ...a) => h[e]?.(...a), disconnect: () => h.disconnect() }; return line; } }
  const sandbox = { console, URLSearchParams, clearTimeout, setTimeout: (f) => setImmediate(f), Date: { now: () => now }, location: { pathname: '/uji/kunci', search },
    document: { getElementById: $, documentElement: root, write() {} }, localStorage: { getItem: () => ID, setItem() {} }, crypto: { getRandomValues: (a) => a.fill(7) }, Twilio: { Device },
    fetch: async (url) => {
      if (!url.includes('/score')) return { ok: true, json: async () => ({ token: 't' }) };
      const card = scores[Math.min(asked++, scores.length - 1)];
      if (!card) throw new Error('no connection');
      return { ok: true, json: async () => card };
    } };
  vm.runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1], sandbox);
  const flush = async () => { for (let i = 0; i < 30; i += 1) await new Promise((r) => { setImmediate(r); }); };
  await flush();
  const hear = (ms, input, output) => { for (let i = 0; i < ms / 50; i += 1) { now += 50; line.emit('volume', input, output); } return root.dataset.s; };
  return { $, props, root, flush, hear, line: () => line, call: async () => { $('panggil').click(); await flush(); line.emit('accept'); } };
}
const card = (calls, last, heard = {}) => ({ calls, last, stories: [...TRICKS, ...LAST_TRICKS].map((t) => (heard[t.id] ? { id: t.id, heard: heard[t.id], name: { en: `<b>${t.id}</b>`, id: t.id } } : { heard: null })) });

test('the page shows whose turn it is, from loudness alone', async () => {
  const p = await page();
  await p.call(); assert.equal(p.hear(800, 0.02, 0), 'open', 'nobody has said anything yet');
  assert.equal(p.hear(2000, 0.02, 0.3), 'talk'); assert.equal(p.$('status').textContent, 'Kancil is talking'); assert.ok(p.props['--m'] > 0.5);
  assert.equal(p.hear(900, 0.02, 0), 'turn');
  assert.equal(p.hear(600, 0.35, 0), 'hear'); assert.ok(p.props['--c'] > 0.3);
  assert.equal(p.hear(700, 0.02, 0), 'think');
  assert.equal(p.hear(1000, 0.02, 0.3), 'talk');
  assert.equal(p.hear(500, 0.35, 0.3), 'cut');
  assert.equal(p.hear(1200, 0.02, 0.3), 'talk', 'it was only a word, he goes on');
  p.$('putus').click(); await p.flush();
  assert.equal(p.root.dataset.s, 'idle'); assert.equal(p.props['--m'], 0);
});

test('a noisy room is not a turn, and a cough does not leave him "thinking" for ever', async () => {
  const p = await page(); await p.call(); p.hear(1000, 0.15, 0.3); p.hear(800, 0.15, 0);
  assert.equal(p.hear(5000, 0.17, 0), 'turn');
  assert.equal(p.hear(400, 0.5, 0), 'hear'); assert.equal(p.hear(700, 0.15, 0), 'think'); assert.equal(p.hear(7000, 0.15, 0), 'turn');
});

test('after the call: who won, and the list of stories', async () => {
  const story = { en: 'The sky is falling', id: 'Langit mau runtuh' };
  for (const [last, picture, words] of [
    [{ ending: 'crocodile_wins', story }, 'won', 'You won. He is out of stories.'],
    [{ ending: 'kancil_escaped', story }, 'lost', 'He got away with this one: The sky is falling'],
    [{ ending: 'time_up', story }, 'idle', 'Time is up, and you are still holding him.'],
    [{ ending: 'hung_up', story }, 'idle', 'You hung up. He will remember that.'],
  ]) {
    // The server needs a moment to write the result down: the first answer after the call is still the old one.
    const p = await page({ scores: [card(1, { ending: 'hung_up' }), card(1, { ending: 'hung_up' }), card(2, last, { 'tree-root': 'caught' })] });
    assert.equal(p.$('panggil').textContent, 'Call him again');
    await p.call(); p.hear(500, 0.02, 0.3); p.$('putus').click(); await p.flush();
    assert.deepEqual([p.root.dataset.s, p.$('status').textContent], [picture, words]);
    assert.match(p.$('hitung').textContent, /You have heard 1\. He has 10 more/);
    assert.match(p.$('cerita').innerHTML, /#i-tree-root/); assert.doesNotMatch(p.$('cerita').innerHTML, /<b>tree-root/, 'names are text, never markup');
    p.$('lang-id').click(); assert.match(p.$('hitung').textContent, /sudah mendengar 1/);
  }
});

test('without the score the page still calls, and says plainly that the call has ended', async () => {
  const p = await page(); assert.equal(p.$('panggil').textContent, 'Call Kancil');
  await p.call(); p.hear(500, 0.02, 0.3); p.$('putus').click(); await p.flush();
  assert.equal(p.$('status').textContent, 'The call has ended.'); assert.equal(p.$('panggil').disabled, false);
  assert.equal((p.$('cerita').innerHTML.match(/<li>/g) ?? []).length, 11);
});
