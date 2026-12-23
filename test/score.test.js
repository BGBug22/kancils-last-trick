// The score card of the call page: which stories this browser has heard, and how the last call ended.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scoreCard } from '../src/score.js';
import { CallerMemory } from '../src/memory.js';
import { TRICKS, LAST_TRICKS } from '../src/tricks.js';
import { startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { tmpDir, page } from './helpers.js';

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

const card = (calls, last, heard = {}) => ({ calls, last, stories: [...TRICKS, ...LAST_TRICKS].map((t) => (heard[t.id] ? { id: t.id, heard: heard[t.id], name: { en: `<b>${t.id}</b>`, id: t.id } } : { heard: null })) });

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

test('the story came to its end: who won is on the page the moment the line closes', async () => {
  const p = await page({ scores: [card(1, { ending: 'hung_up' }), card(2, { ending: 'crocodile_wins' }, { 'tree-root': 'caught' })] });
  await p.call(); p.server('talk'); p.hear(2000, 0.02, 0.3); p.server('end', 'talk'); await p.flush(); p.hear(2000, 0, 0.3);
  assert.match(p.$('hitung').textContent, /four at most/, 'not while he is still talking');
  p.$('putus').click(); for (let i = 0; i < 12; i += 1) await null;   // no timer, no new request
  assert.deepEqual([p.root.dataset.s, p.$('status').textContent], ['won', 'You won. He is out of stories.']); assert.match(p.$('hitung').textContent, /You have heard 1\./);
  // It could not be fetched early: then it is asked for as before.
  const q = await page({ scores: [card(1, { ending: 'hung_up' }), null, card(2, { ending: 'crocodile_wins' })] });
  await q.call(); q.server('talk'); q.hear(2000, 0.02, 0.3); q.server('end'); await q.flush(); q.$('putus').click(); await q.flush(); assert.equal(q.root.dataset.s, 'won');
});

test('without the score the page still calls, and says plainly that the call has ended', async () => {
  const p = await page(); assert.equal(p.$('panggil').textContent, 'Call Kancil');
  await p.call(); p.hear(500, 0.02, 0.3); p.$('putus').click(); await p.flush();
  assert.equal(p.$('status').textContent, 'The call has ended.'); assert.equal(p.$('panggil').disabled, false);
  assert.equal((p.$('cerita').innerHTML.match(/<li>/g) ?? []).length, 11);
});
