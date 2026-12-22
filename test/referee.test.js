// The referee has a veto and nothing else: he can save the player from a misunderstanding, never make him lose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CallSession } from '../src/session.js';
import { isDoubtful, refereeMessages, secondOpinion } from '../src/referee.js';
import { classifyIntent } from '../src/intent.js';
import { sessionConfigFromEnv } from '../src/server.js';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';

const ALL = [...TRICKS, ...LAST_TRICKS].map((t) => localize(t, 'en'));
const by = (id) => ALL.find((t) => t.id === id);
const bigger = by('bigger-crocodile');

/** A call in which Kancil has just told the story of the bigger crocodile. `verdict` is the referee's answer. */
async function call({ verdict = async function* () { yield 'NO'; }, config = {} } = {}) {
  const sent = []; const logs = []; const asked = []; const ended = [];
  const llm = { name: 'fake', async *stream(o) { if (o.purpose !== 'referee') { yield 'He looks very angry.'; return; } asked.push(o); yield* verdict(o); } };
  const memory = { get: () => ({ calls: 7, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [] }), keyFor: () => 'x', recordCall: (_, r) => ended.push(r) };
  const s = new CallSession({
    send: (m) => sent.push(m), llm, memory, log: (event, data) => logs.push({ event, ...data }),
    config: { defaultLang: 'en', replyStyle: { en: 'reaction', id: 'free' }, secondOpinion: { en: true, id: false }, idleNudgeMs: 0, endDelayMsPerChar: 0, ...config },
  });
  const say = (voicePrompt) => s.handle({ type: 'prompt', voicePrompt, last: true });
  await s.handle({ type: 'setup', from: '+1', customParameters: { lang: 'en' } });
  await say('Hello.');
  assert.equal(s.game.trick.id, 'bigger-crocodile');
  return { s, say, sent, logs, asked, ended, texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token), beats: () => logs.filter((l) => l.event === 'kancil').map((l) => l.beat) };
}

test('only a surrender that was not said in so many words is doubtful', () => {
  for (const t of ['Okay.', 'Yes, fine.', "Okay, I'm letting you go.", 'No.', 'Why should I fight him?', 'You are lying to me again.']) assert.equal(isDoubtful(t, bigger, 'en'), false, t);
  for (const t of ['I will fight him after dinner.', 'Where is he? I will fight him right now!']) assert.equal(isDoubtful(t, bigger, 'en'), true, t);
});

test('his answer is read strictly: anything but a clear yes or no leaves the rules in charge', async () => {
  const ask = (answer, budgetMs = 50) => secondOpinion({ llm: { stream: answer }, trick: bigger, text: 'I will fight him after dinner.', lastLine: bigger.pitch, budgetMs });
  const saying = (t) => async function* () { yield* t.match(/.{1,3}/gs) ?? []; };
  for (const [t, meant] of [['NO', false], ['No.', false], [' **NO**', false], ['YES', true], ['Yes, he does.', true], ['Nope', null], ['Maybe not', null], ['The answer is NO', null], ['', null]]) {
    assert.equal((await ask(saying(t))).meant, meant, JSON.stringify(t));
  }
  const broken = await ask(async function* () { throw new Error('Groq HTTP 429: org_abc99 is over its limit'); });
  assert.equal(broken.meant, null); assert.match(broken.reason, /org_\[redacted\]/);
  const slow = await ask(async function* ({ signal }) { await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true })); });
  assert.equal(slow.meant, null); assert.match(slow.reason, /no answer within 50 ms/);
});

test('a joke in Kancil\'s own words no longer ends the game', async () => {
  const c = await call();
  await c.say('I will fight him after dinner.'); c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press']);
  assert.equal(c.texts()[2], `He looks very angry. ${bigger.press}`);
  assert.equal(c.sent.some((m) => m.type === 'end'), false);
  assert.equal(c.logs.find((l) => l.event === 'second_opinion').meant, false);
  assert.equal(c.asked[0].temperature, 0);
});

test('really giving in still loses, and so does giving in when the referee is late, broken or unclear', async () => {
  const late = async function* ({ signal }) { await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true })); };
  for (const verdict of [async function* () { yield 'YES'; }, late, async function* () { throw new Error('no quota'); }, async function* () { yield 'Hmm.'; }]) {
    const c = await call({ verdict, config: { secondOpinionBudgetMs: 60 } });
    await c.say('What? In my river? I will fight him now!'); c.s.close();
    assert.equal(c.beats().at(-1), 'escape');
    assert.equal(c.texts().at(-1), bigger.escape);
    assert.equal(c.ended[0].fellFor, 'bigger-crocodile');
  }
});

test('refusals and questions are never put to him, so he cannot turn them into anything', async () => {
  const c = await call({ verdict: async function* () { yield 'YES'; } });
  await c.say('Why should I look down?'); await c.say('No, I will eat you now.'); await c.say('No.'); c.s.close();
  assert.equal(c.asked.length, 0);
  assert.equal(c.beats().includes('escape'), false);
});

test('he pauses in the middle of the joke: both halves are judged together, with one reply', async () => {
  const seen = [];
  const c = await call({ verdict: async function* ({ messages, signal }) {
    seen.push(messages[1].content);
    if (seen.length === 1) await new Promise((r) => signal.addEventListener('abort', r, { once: true }));
    yield 'NO';
  } });
  const first = c.say('I will fight him, sure.');
  await new Promise((r) => setTimeout(r, 5));
  await c.say('Right after dinner.'); await first; c.s.close();
  assert.match(seen[1], /The crocodile answers: "I will fight him, sure\. Right after dinner\."/);
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press']);
});

test('a key, silence, the clock or a hang-up while he is thinking', async () => {
  const thinking = async function* ({ signal }) { await new Promise((r) => { const t = setTimeout(r, 40); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); }); yield 'YES'; };
  const key = await call({ verdict: thinking });
  const p = key.say('I will fight him after dinner.'); await key.s.handle({ type: 'dtmf', digit: '2' }); await p; key.s.close();
  assert.deepEqual(key.beats(), ['open', 'pitch', 'switch']);
  const quiet = await call({ verdict: thinking });
  const q = quiet.say('I will fight him right now!'); await quiet.say(' '); await q; quiet.s.close();
  assert.deepEqual(quiet.beats(), ['open', 'pitch', 'escape']);
  const clock = await call({ verdict: thinking, config: { game: { timeLimitMs: 20 } } });
  await clock.say('I will fight him right now!'); await new Promise((r) => setTimeout(r, 30)); clock.s.close();
  assert.deepEqual(clock.beats(), ['open', 'pitch', 'time_up']);
  const gone = await call({ verdict: thinking });
  const g = gone.say('I will fight him right now!'); gone.s.close(); await g;
  assert.deepEqual(gone.beats(), ['open', 'pitch']);
  assert.equal(gone.ended[0].ending, 'hung_up');
});

test('he is asked about every story in full words, and only in English for now', () => {
  for (const trick of ALL) {
    const [sys, user] = refereeMessages({ trick, text: 'Say "yes" to me.', lastLine: trick.pitch });
    assert.doesNotMatch(sys.content + user.content, /undefined|null/);
    assert.ok(user.content.includes("Say 'yes' to me."));
    const notes = user.content.split('Kancil just said:')[0];
    assert.doesNotMatch(notes, /\byour?\b/i, `the referee is not Kancil: ${notes}`);
  }
  assert.deepEqual(sessionConfigFromEnv({}).secondOpinion, { en: true, id: false });
  assert.equal(sessionConfigFromEnv({ SECOND_OPINION_EN: '0' }).secondOpinion.en, false);
});

test('joking threats: the rules alone already keep these from ending the game', () => {
  const rows = JSON.parse(readFileSync(new URL('../corpus/witty.json', import.meta.url), 'utf8'));
  const n = { jokes: 0, lost: 0, real: 0, kept: 0 };
  for (const r of rows) {
    const fell = classifyIntent(r.text, localize([...TRICKS, ...LAST_TRICKS].find((t) => t.id === r.trick), r.lang), r.lang) === 'fall';
    if (r.goesAlong) { n.real += 1; n.kept += fell; } else { n.jokes += 1; n.lost += fell; }
  }
  assert.ok(n.lost <= 13, `${n.lost} of ${n.jokes} jokes end the game without the referee`);
  assert.ok(n.kept >= n.real - 2, `${n.kept} of ${n.real} real surrenders count`);
});
