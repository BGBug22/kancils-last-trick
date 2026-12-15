import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CallerMemory } from '../src/memory.js';
import { tmpDir } from './helpers.js';

test('remembers a caller across instances without storing the phone number', () => {
  const dir = tmpDir();
  const number = '+6281234567890';
  const m1 = new CallerMemory({ dir });
  assert.equal(m1.get(number).calls, 0);
  m1.recordCall(number, { ending: 'crocodile_wins', failedTricks: ['royal-count', 'tree-root'], fellFor: null });
  m1.recordCall(number, { ending: 'kancil_escaped', failedTricks: ['royal-count'], fellFor: 'ginger-salt' });

  const m2 = new CallerMemory({ dir }); // fresh process, same data directory
  const rec = m2.get(number);
  assert.equal(rec.calls, 2);
  assert.equal(rec.crocWins, 1);
  assert.equal(rec.kancilEscapes, 1);
  assert.deepEqual(rec.failedTricks, ['royal-count', 'tree-root']);
  assert.deepEqual(rec.fellFor, ['ginger-salt']);
  assert.equal(rec.lastEnding, 'kancil_escaped');

  const onDisk = readFileSync(join(dir, 'callers.json'), 'utf8');
  assert.ok(!onDisk.includes('6281234567890'), 'plain number must not be on disk');
  assert.match(Object.keys(JSON.parse(onDisk).callers)[0], /^[0-9a-f]{64}$/);
  assert.equal(m2.get('+15550100002').calls, 0, 'other callers are separate');
});

test('hash depends on the secret salt', () => {
  const a = new CallerMemory({ dir: tmpDir(), salt: 'a' });
  const b = new CallerMemory({ dir: tmpDir(), salt: 'b' });
  assert.notEqual(a.keyFor('+15550100001'), b.keyFor('+15550100001'));
});

test('withheld numbers get no memory', () => {
  const m = new CallerMemory({ dir: tmpDir() });
  for (const from of ['', 'anonymous', undefined]) {
    assert.equal(m.keyFor(from), null);
    m.recordCall(from, { ending: 'crocodile_wins', failedTricks: ['tree-root'] });
    assert.equal(m.get(from).calls, 0);
  }
});

test('hang-ups and draws are counted', () => {
  const m = new CallerMemory({ dir: tmpDir() });
  m.recordCall('+15550100003', { ending: 'hung_up', failedTricks: ['tree-root'] });
  m.recordCall('+15550100003', { ending: 'time_up', failedTricks: [] });
  const r = m.get('+15550100003');
  assert.equal(r.hangUps, 1);
  assert.equal(r.draws, 1);
  assert.deepEqual(r.failedTricks, ['tree-root']);
});
