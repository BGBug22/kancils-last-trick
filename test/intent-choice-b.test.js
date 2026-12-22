// Choice B (audit 4): fall only on real compliance/agreement; asking is
// neutral; threatening/refusing/mocking is resist. Cases in
// intent-choice-b-cases.js were written before the fix; old scores were
// en 45/55 (false-fall 30.3%, missed-fall 0%) and id 45/55 (21.2%, 9.1%).
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent } from '../src/intent.js';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { CHOICE_B_EN, CHOICE_B_ID } from './intent-choice-b-cases.js';

const trick = (id, lang) => localize([...TRICKS, ...LAST_TRICKS].find((t) => t.id === id), lang);

function score(rows, lang) {
  let right = 0; let falseFall = 0; let nonFall = 0; let missedFall = 0; let falls = 0;
  const misses = [];
  for (const [text, key, expect] of rows) {
    const got = classifyIntent(text, trick(key, lang), lang);
    if (got === expect) right += 1; else misses.push(`${key}: "${text}" expect ${expect} got ${got}`);
    if (expect !== 'fall') { nonFall += 1; if (got === 'fall') falseFall += 1; }
    if (expect === 'fall') { falls += 1; if (got !== 'fall') missedFall += 1; }
  }
  return { right, total: rows.length, falseFall, nonFall, missedFall, falls, misses };
}

for (const [lang, rows] of [['en', CHOICE_B_EN], ['id', CHOICE_B_ID]]) {
  test(`choice B (${lang}): 55 cases, all 11 tricks, false-fall <=5%, missed-fall <=10%`, () => {
    assert.equal(rows.length, 55);
    assert.equal(new Set(rows.map((r) => r[1])).size, 11, 'covers all 11 tricks');
    for (const label of ['fall', 'resist', 'neutral']) assert.ok(rows.some((r) => r[2] === label));
    const s = score(rows, lang);
    console.log(`choice-b ${lang}: ${s.right}/${s.total} right; false-fall ${s.falseFall}/${s.nonFall}; missed-fall ${s.missedFall}/${s.falls}`);
    for (const m of s.misses) console.log(`  MISS ${m}`);
    assert.ok(s.falseFall / s.nonFall <= 0.05, `false-fall ${s.falseFall}/${s.nonFall}\n${s.misses.join('\n')}`);
    assert.ok(s.missedFall / s.falls <= 0.10, `missed-fall ${s.missedFall}/${s.falls}\n${s.misses.join('\n')}`);
  });
}

test('choice B: the audit examples', () => {
  assert.equal(classifyIntent('Who is he?', trick('bigger-crocodile', 'en'), 'en'), 'neutral');
  assert.equal(classifyIntent('Mana gongnya?', trick('kings-gong', 'id'), 'id'), 'neutral');
  assert.equal(classifyIntent('This is my river and you are my lunch', trick('bigger-crocodile', 'en'), 'en'), 'resist');
  assert.equal(classifyIntent('Sing while I chew', trick('last-song', 'en'), 'en'), 'resist');
  assert.equal(classifyIntent('Hadiahnya kamu kumakan', trick('honest-kancil', 'id'), 'id'), 'resist');
  assert.equal(classifyIntent('Where is he? I will fight him right now!', trick('bigger-crocodile', 'en'), 'en'), 'fall');
});
