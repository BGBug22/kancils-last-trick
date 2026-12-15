// Guard test (Stage 2, step E): Indonesian Kancil always says "aku", never "saya".
// Scans every Indonesian text that can reach the caller's ear or steer the model:
// scripted lines, trick fields, director notes for every beat, and the system prompt.
// The one allowed "saya" is inside the prohibition itself: Jangan pernah "saya".
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { LINES, directorNote, buildMessages } from '../src/persona.js';
import { Game } from '../src/game.js';

const ALL = [...TRICKS, ...LAST_TRICKS].map((t) => localize(t, 'id'));
const BEATS = ['open', 'nudge', 'press', 'fluster', 'switch', 'last_trick', 'escape', 'concede', 'time_up', 'bye'];
const MEMORIES = [
  undefined,
  { calls: 1, lastEnding: 'crocodile_wins', crocWins: 1 },
  { calls: 2, lastEnding: 'kancil_escaped', kancilEscapes: 2 },
  { calls: 3, lastEnding: 'time_up', crocWins: 2, kancilEscapes: 2 },
];

test('guard: no "saya" in any Indonesian scripted line or trick field', () => {
  const spoken = [];
  const walk = (v, name) => {
    if (typeof v === 'string') spoken.push([name, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${name}[${i}]`));
  };
  walk(LINES.id, 'LINES.id');
  for (const t of ALL) {
    for (const key of ['name', 'premise', 'ask', 'pitch', 'press', 'press2', 'escape']) walk(t[key], `${t.id}.${key}`);
  }
  assert.ok(spoken.length > 70, `guard scanned only ${spoken.length} texts`);
  for (const [name, line] of spoken) {
    assert.doesNotMatch(line, /\bsaya\b/i, `${name} must use "aku", not "saya": ${line}`);
  }
});

test('guard: no "saya" in any Indonesian director note, for every beat, trick and memory', () => {
  let checked = 0;
  for (const trick of ALL) {
    for (const kind of BEATS) {
      for (const memory of MEMORIES) {
        const note = directorNote({ kind, lang: 'id', trick, failedTrick: trick, memory, mood: 'panicked', pressCount: 2, round: 3 });
        assert.doesNotMatch(note, /\bsaya\b/i, `${kind}/${trick.id}: ${note}`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, ALL.length * BEATS.length * MEMORIES.length);
});

test('guard: system prompt orders "aku" and its only "saya" is the prohibition itself', () => {
  const system = buildMessages({ beat: new Game({ lang: 'id' }).start() })[0].content;
  assert.match(system, /Sebut dirimu "aku"/);
  const withoutProhibition = system.replace(/Jangan pernah "saya", "gue", atau "hamba"\./, '');
  assert.doesNotMatch(withoutProhibition, /\bsaya\b/i, 'a stray "saya" in the prompt teaches the model to say it');
});

test('tree-root trick is staged: surrender first, then the root, then the push', () => {
  const root = ALL.find((t) => t.id === 'tree-root');
  assert.match(root.premise, /bertahap/);
  const surrender = root.pitch.search(/aku kalah/);
  const rootClaim = root.pitch.search(/bukan kakiku/);
  const push = root.pitch.search(/[Ll]epas dulu akarnya/);
  assert.ok(surrender >= 0 && surrender < rootClaim && rootClaim < push, root.pitch);
  assert.match(root.press, /Coba rasakan/);
  assert.match(root.press2, /sekarang/);
});
