import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, moodOf, ENDINGS } from '../src/game.js';
import { TRICKS, LAST_TRICKS, LANGS, localize } from '../src/tricks.js';

const fresh = () => ({ calls: 0, crocWins: 0, kancilEscapes: 0, draws: 0, failedTricks: [], fellFor: [] });
const clock = (t = 0) => { const c = () => c.t; c.t = t; return c; };

test('every trick is complete in both languages', () => {
  for (const t of [...TRICKS, ...LAST_TRICKS]) {
    for (const lang of LANGS) {
      const l = localize(t, lang);
      for (const k of ['name', 'premise', 'ask', 'pitch', 'press', 'escape']) {
        assert.ok(typeof l[k] === 'string' && l[k].length > 10, `${t.id}.${lang}.${k}`);
      }
      assert.ok(l.fallPhrases.length >= 3, `${t.id}.${lang}.fallPhrases`);
    }
  }
  assert.equal(new Set([...TRICKS, ...LAST_TRICKS].map((t) => t.id)).size, TRICKS.length + LAST_TRICKS.length);
});

test('opening beat', () => {
  const g = new Game({ memory: fresh(), now: clock() });
  const b = g.start();
  assert.equal(b.kind, 'open');
  assert.equal(b.round, 1);
  assert.equal(b.mood, 'smug');
  assert.equal(b.trick.last, false);
  assert.throws(() => g.start());
});

for (const [lang, yes, no, meh] of [
  ['en', 'Okay, fine, go ahead', 'No way, liar', 'Hmm, tell me more'],
  ['id', 'Baiklah, kulepas kamu', 'Bohong, tidak mau', 'Hmm, terus bagaimana'],
]) {
  test(`[${lang}] ending: Kancil escapes when the caller falls for the trick`, () => {
    const g = new Game({ memory: fresh(), now: clock(), lang });
    const first = g.start().trick.id;
    assert.equal(g.onCallerTurn(meh).kind, 'pitch');
    const b = g.onCallerTurn(yes);
    assert.equal(b.kind, 'escape');
    assert.equal(b.ending, 'kancil_escaped');
    assert.equal(b.ended, true);
    assert.equal(b.lang, lang);
    assert.deepEqual(g.result().fellFor, first);
    assert.equal(g.onCallerTurn(meh).kind, 'after_end');
  });

  test(`[${lang}] ending: crocodile wins after refusing every trick, the 4th is a "last trick"`, () => {
    const g = new Game({ memory: fresh(), now: clock(), lang });
    const seen = [g.start().trick.id];
    assert.equal(g.onCallerTurn(meh).kind, 'pitch');
    const b2 = g.onCallerTurn(no); assert.equal(b2.kind, 'switch'); seen.push(b2.trick.id);
    const b3 = g.onCallerTurn(no); assert.equal(b3.kind, 'switch'); seen.push(b3.trick.id);
    const b4 = g.onCallerTurn(no); assert.equal(b4.kind, 'last_trick'); assert.equal(b4.trick.last, true); seen.push(b4.trick.id);
    const b5 = g.onCallerTurn(no);
    assert.equal(b5.kind, 'concede');
    assert.equal(b5.ending, 'crocodile_wins');
    assert.equal(new Set(seen).size, 4, 'no trick repeats within a call');
    assert.deepEqual(g.result().failedTricks, seen);
    assert.equal(b5.mood, 'panicked');
  });

  test(`[${lang}] neutral answers make Kancil press, then give up on the trick`, () => {
    const g = new Game({ memory: fresh(), now: clock(), lang });
    const t1 = g.start().trick.id;
    assert.equal(g.onCallerTurn(meh).kind, 'pitch');
    assert.equal(g.onCallerTurn(meh).kind, 'press');
    assert.equal(g.onCallerTurn(meh).kind, 'press');
    const b = g.onCallerTurn(meh);
    assert.equal(b.kind, 'switch');
    assert.equal(b.failedTrick.id, t1);
    assert.notEqual(b.trick.id, t1);
  });
}

test('ending: time up, both when the caller speaks late and when nobody speaks', () => {
  const c = clock(1000);
  const g = new Game({ memory: fresh(), now: c, config: { timeLimitMs: 60_000 } });
  g.start();
  assert.equal(g.onCallerTurn('hmm').kind, 'pitch');
  c.t += 59_000;
  assert.equal(g.onCallerTurn('hmm').kind, 'press');
  c.t += 2_000;
  const b = g.onCallerTurn('okay fine');
  assert.equal(b.kind, 'time_up');
  assert.equal(b.ending, 'time_up');

  const g2 = new Game({ memory: fresh(), now: clock() });
  g2.start();
  assert.equal(g2.onTimeout().ending, 'time_up');
  assert.equal(g2.onTimeout(), null);
  assert.ok(ENDINGS.includes('time_up') && ENDINGS.includes('kancil_escaped') && ENDINGS.includes('crocodile_wins'));
});

test('interrupts shake Kancil: confidence drops, mood changes, second barge-in kills the trick', () => {
  const g = new Game({ memory: fresh(), now: clock() });
  const t1 = g.start().trick.id;
  assert.equal(g.onCallerTurn('hmm what').kind, 'pitch');
  assert.equal(g.mood, 'smug');
  const s1 = g.onInterrupt('The King sent');
  assert.equal(s1.confidence, 55);
  assert.equal(s1.mood, 'nervous');
  assert.equal(s1.willAbandonTrick, false);
  const b1 = g.onCallerTurn('hmm what');
  assert.equal(b1.kind, 'fluster');
  assert.equal(b1.cutOff, 'The King sent');
  assert.equal(b1.trick.id, t1);
  const s2 = g.onInterrupt('I only need');
  assert.equal(s2.mood, 'panicked');
  assert.equal(s2.willAbandonTrick, true);
  const b2 = g.onCallerTurn('hmm what');
  assert.equal(b2.kind, 'switch');
  assert.equal(b2.wasInterrupted, true);
  assert.notEqual(b2.trick.id, t1);
  assert.deepEqual(g.failedThisCall[0], { id: t1, reason: 'interrupted' });
});

test('mood thresholds', () => {
  assert.equal(moodOf(80), 'smug');
  assert.equal(moodOf(64), 'nervous');
  assert.equal(moodOf(34), 'panicked');
});

test('keypad drives the story too', () => {
  const g = new Game({ memory: fresh(), now: clock() });
  g.start();
  assert.equal(g.onCallerTurn('hmm').kind, 'pitch');
  assert.equal(g.onDtmf('2').kind, 'switch');
  assert.equal(g.onDtmf('5').kind, 'press');
  assert.equal(g.onDtmf('1').kind, 'escape');
});

test('never reuses a trick that already failed on this caller', () => {
  const failed = ['royal-count', 'tree-root', 'ginger-salt', 'last-song'];
  const mem = { ...fresh(), calls: 1, crocWins: 1, failedTricks: failed, lastEnding: 'crocodile_wins' };
  const g = new Game({ memory: mem, now: clock() });
  const seen = [g.start().trick.id];
  for (let i = 0; i < 3; i += 1) seen.push(g.onCallerTurn('no').trick.id);
  for (const id of seen) assert.ok(!failed.includes(id), `${id} was reused`);
  assert.equal(g.recycled, false);
});

test('recycles only when the whole repertoire has failed, and is wary of a caller who won before', () => {
  const mem = { ...fresh(), calls: 3, crocWins: 3, failedTricks: TRICKS.map((t) => t.id), lastEnding: 'crocodile_wins' };
  const g = new Game({ memory: mem, now: clock() });
  const b = g.start();
  assert.equal(b.recycled, true);
  assert.ok(g.confidence < 65, 'starts below smug against a three-time winner');
});

test('same inputs, same story (deterministic)', () => {
  const run = () => {
    const g = new Game({ memory: fresh(), now: clock() });
    const out = [g.start()];
    for (const s of ['hmm', 'no', 'tell me more', 'liar', 'never']) out.push(g.onCallerTurn(s));
    return out.map((b) => `${b.kind}:${b.trick.id}:${b.confidence}`);
  };
  assert.deepEqual(run(), run());
});

test('switching language mid-call keeps the story state', () => {
  const g = new Game({ memory: fresh(), now: clock(), lang: 'en' });
  const en = g.start();
  g.setLang('id');
  const b = g.onCallerTurn('Hmm, terus bagaimana');
  assert.equal(b.lang, 'id');
  assert.equal(b.trick.id, en.trick.id);
  assert.notEqual(b.trick.press, en.trick.press);
});

test('silence nudges without advancing the story', () => {
  const g = new Game({ lang: 'en' });
  const open = g.start();
  const nudge = g.onSilence();
  assert.equal(nudge.kind, 'nudge');
  assert.equal(nudge.trick.id, open.trick.id);
  assert.equal(nudge.round, 1);
  assert.ok(nudge.confidence < open.confidence);
  // the caller can still refuse the same trick afterwards
  assert.equal(g.onCallerTurn('Hmm.').kind, 'pitch');
  assert.equal(g.onCallerTurn('No.').kind, 'switch');
  const g2 = new Game({ lang: 'id' });
  assert.equal(g2.onSilence(), null, 'no nudge before the call starts');
});
