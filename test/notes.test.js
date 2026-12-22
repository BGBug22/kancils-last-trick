// Call notes: in memory by default, on disk for a limited time only when asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CallNotes } from '../src/notes.js';
import { startServer, configFromEnv } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { runScript } from '../sim/simulator.js';
import { tmpDir } from './helpers.js';

const DAY = 86_400_000;
const FILE = 'call-notes.jsonl';

test('by default nothing is written to disk, and only the last two hundred events are held', async () => {
  const dir = tmpDir();
  const n = new CallNotes({ dir });
  for (let i = 0; i < 250; i += 1) n.add('caller', { text: `line ${i}` });
  await n.writing;
  assert.equal(n.list().length, 200);
  assert.equal(n.list().at(-1).text, 'line 249');
  assert.equal(existsSync(join(dir, FILE)), false);
});

test('with KEEP_NOTES_DAYS they survive a restart, readable by the owner of the process only', async () => {
  const dir = tmpDir();
  const a = new CallNotes({ dir, keepDays: 7 });
  a.add('call_start', { lang: 'en' }); a.add('caller', { text: 'Hello.' });
  await a.writing;
  const b = new CallNotes({ dir, keepDays: 7 });
  assert.deepEqual(b.list().map((e) => [e.event, e.text]), [['call_start', undefined], ['caller', 'Hello.']]);
  assert.equal(statSync(join(dir, FILE)).mode & 0o777, 0o600);
  b.add('kancil', { text: 'Hello!' });
  await b.writing;
  assert.equal(new CallNotes({ dir, keepDays: 7 }).list().length, 3);
});

test('old notes disappear by themselves, from the list and from the file', async () => {
  const dir = tmpDir();
  let now = Date.parse('2026-12-01T00:00:00Z');
  const a = new CallNotes({ dir, keepDays: 7, now: () => now });
  a.add('caller', { text: 'old' });
  now += 6 * DAY; a.add('caller', { text: 'new' });
  await a.writing;
  now += 2 * DAY;
  assert.deepEqual(a.list().map((e) => e.text), ['new']);
  assert.deepEqual(new CallNotes({ dir, keepDays: 7, now: () => now }).list().map((e) => e.text), ['new']);
  assert.doesNotMatch(readFileSync(join(dir, FILE), 'utf8'), /"old"/);
});

test('a half-written or foreign line is skipped, not fatal', () => {
  const dir = tmpDir();
  writeFileSync(join(dir, FILE), `{"t":"${new Date().toISOString()}","event":"caller","text":"ok"}\n[1]\nnull\n{"t":"2026-`);
  assert.deepEqual(new CallNotes({ dir, keepDays: 7 }).list().map((e) => e.text), ['ok']);
});

test('switching it off deletes what was kept', async () => {
  const dir = tmpDir();
  const a = new CallNotes({ dir, keepDays: 7 });
  a.add('caller', { text: 'secret' }); await a.writing;
  assert.deepEqual(new CallNotes({ dir }).list(), []);
  assert.equal(existsSync(join(dir, FILE)), false);
});

test('a disk that refuses costs one warning, never a call', async () => {
  const dir = tmpDir();
  writeFileSync(join(dir, 'not-a-directory'), '');
  const warnings = [];
  const n = new CallNotes({ dir: join(dir, 'not-a-directory'), keepDays: 7, onWarn: (m) => warnings.push(m) });
  n.add('caller', { text: 'one' }); n.add('caller', { text: 'two' });
  await n.writing;
  assert.equal(n.list().length, 2);
  assert.ok(warnings.length >= 1 && warnings.length <= 2, warnings.join(' | '));
});

test('on the server: the transcript of a call is still there after a restart, and stays out of the server log', async () => {
  const dataDir = tmpDir();
  const logs = [];
  const boot = () => startServer({
    port: 0, llm: new MockLLM(), dataDir, config: { endDelayMsPerChar: 0 }, log: (event, data) => logs.push({ event, ...data }),
    guards: { debugToken: 'debug-key-for-tests', maxConcurrent: 4, maxPerCallerPerHour: 100, ...configFromEnv({ KEEP_NOTES_DAYS: '14' }), debugToken: 'debug-key-for-tests' },
  });
  const read = async (s) => (await fetch(`http://127.0.0.1:${s.port}/uji/debug-key-for-tests/transkrip`)).json();
  const a = await boot();
  await runScript({ url: `ws://127.0.0.1:${a.port}/ws`, setup: { from: '+15550100041', lang: 'en' }, steps: [{ say: 'Zebra crossing.' }] });
  await new Promise((r) => setTimeout(r, 60));
  const before = await read(a);
  await a.close();
  const b = await boot();
  try {
    assert.deepEqual(await read(b), before);
    assert.ok(before.some((e) => e.event === 'caller' && e.text === 'Zebra crossing.'));
    assert.ok(before.some((e) => e.event === 'call_end'));
    assert.doesNotMatch(JSON.stringify(before), /15550100041/);
    assert.doesNotMatch(JSON.stringify(logs), /Zebra/);
  } finally { await b.close(); }
  assert.equal(configFromEnv({}).keepNotesDays, 0);
});
