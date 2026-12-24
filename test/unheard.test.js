// A story the caller never heard is told again. It cannot fail, and it cannot win.
// The first test replays the live English call of 23 Dec 2026, 03.46 WIB: "No, I will eat you!" arrived as
// "No." and "I will you.", so a new story started in the middle of his sentence, and Kancil then pressed on
// ("A little ginger, a little salt?") with a story that had never been told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallSession } from '../src/session.js';
import { Game } from '../src/game.js';
import { TRICKS, localize } from '../src/tricks.js';
import { directorNote, scriptedLine } from '../src/persona.js';
import { LEADS } from '../src/reaction.js';

const by = (id, lang = 'en') => localize(TRICKS.find((t) => t.id === id), lang);

function call({ calls = 1, lang = 'en', style = 'reaction', answer, config = {}, now } = {}) {
  const sent = []; const logs = []; const ended = [];
  const llm = { name: 'fake', async *stream(o) { if (answer) { yield* answer(o); return; } yield style === 'free' ? scriptedLine(o.beat) : 'He looks hungry today.'; } };
  const memory = { get: () => ({ calls, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [] }), keyFor: () => 'x', recordCall: (_, r) => ended.push(r) };
  const s = new CallSession({ ...(now ? { now } : {}), send: (m) => sent.push(m), llm, memory, log: (event, data) => logs.push({ event, ...data }),
    config: { defaultLang: lang, replyStyle: { en: style, id: 'free' }, idleNudgeMs: 0, endDelayMsPerChar: 0, ...config } });
  return {
    s, logs, ended,
    start: () => s.handle({ type: 'setup', from: '+1', customParameters: { lang } }),
    say: (voicePrompt) => s.handle({ type: 'prompt', voicePrompt, last: true }),
    cut: (utteranceUntilInterrupt) => s.handle({ type: 'interrupt', utteranceUntilInterrupt }),
    texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token),
    beats: () => logs.filter((l) => l.event === 'kancil').map((l) => l.beat),
  };
}

test('live call: a refusal that arrives in two pieces costs one story, and the new one is told from the start', async () => {
  const c = call();
  await c.start(); await c.say('Hello?'); await c.say('Why?');
  const press = c.texts().at(-1);
  await c.cut(press.slice(0, press.indexOf('wood')));
  await c.say('No.');
  await c.cut('');                       // he is still talking: not a word of the new story was spoken
  await c.say('I will you.');
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press', 'switch', 'retell']);
  assert.ok(LEADS.cut.some((l) => c.texts().at(-1) === `${l} ${by('ginger-salt').pitch}`), c.texts().at(-1));
  await c.say('You are lying.');
  assert.deepEqual(c.beats().at(-1), 'switch');
  c.s.close();
  assert.deepEqual(c.ended[0].failedTricks, ['tree-root', 'ginger-salt'], 'the second story failed once it had been heard');
  const cuts = c.logs.filter((l) => l.event === 'interrupt');
  assert.deepEqual(cuts.map((l) => l.tellAgain), [false, true]);
  assert.equal(cuts[1].mood, cuts[0].mood === 'smug' ? 'nervous' : cuts[1].mood, 'going on talking is not a second barge-in');
});

test('a bare "Why?" and a hesitant "Hello?" are answered at once, without the model', async () => {
  const c = call({ answer: async function* () { yield 'This must not be asked.'; } });
  await c.start(); await c.say('Hello?'); await c.say('Why?'); c.s.close();
  assert.deepEqual(c.logs.filter((l) => l.event === 'kancil').map((l) => l.source), ['script', 'script', 'script']);
  assert.ok(LEADS.greeting.some((l) => c.texts()[1].startsWith(l)));
  assert.equal(c.texts()[2], `${by('tree-root').because} ${by('tree-root').press}`);
});

test('told again only once, and only if it was really missed', async () => {
  const pitch = by('ginger-salt').pitch;
  const open = async () => { const c = call(); await c.start(); await c.say('Hello.'); await c.say('No.'); return c; };
  const heard = (c, share) => { const t = c.texts().at(-1); const at = t.indexOf(pitch); return t.slice(0, at + Math.round(pitch.length * share)); };

  const twice = await open();
  await twice.cut(''); await twice.say('Hmm.'); await twice.cut(''); await twice.say('No.'); twice.s.close();
  assert.deepEqual(twice.beats().slice(2), ['switch', 'retell', 'switch']);

  const most = await open();
  await most.cut(heard(most, 0.8)); await most.say('No.'); most.s.close();
  assert.equal(most.beats().at(-1), 'switch', 'he heard it and refused');

  const part = await open();
  await part.cut(heard(part, 0.4)); await part.say('No.'); part.s.close();
  assert.equal(part.beats().at(-1), 'switch', 'a clear refusal of a half-heard story counts');

  const what = await open();
  await what.cut(heard(what, 0.4)); await what.say('What?'); what.s.close();
  assert.equal(what.beats().at(-1), 'retell', 'a confused "what?" does not');
});

test('nobody loses to a story he did not hear, unless he plainly lets go', async () => {
  const c = call(); await c.start(); await c.say('Hello.'); await c.say('No.'); await c.cut('');
  await c.say('Okay.'); assert.equal(c.beats().at(-1), 'retell');
  c.s.close();
  const d = call(); await d.start(); await d.say('Hello.'); await d.say('No.'); await d.cut('');
  await d.say('Okay, you can go.'); assert.equal(d.beats().at(-1), 'escape');
  d.s.close();
});

test('he speaks again while the new story is still being prepared: it was never sent, so it is told now', async () => {
  let n = 0;
  const c = call({ answer: async function* ({ signal }) { n += 1; if (n === 1) await new Promise((r) => signal.addEventListener('abort', r, { once: true })); yield 'My knees are very bony.'; } });
  await c.start(); await c.say('Hello.');
  const first = c.say('No, I will never do that.');
  await new Promise((r) => setTimeout(r, 5));
  await c.say('I will eat you instead.'); await first; c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'retell']);
  assert.ok(c.texts().at(-1).endsWith(by('ginger-salt').pitch));
  assert.deepEqual(c.ended[0].failedTricks, ['tree-root']);
});

test('words of the previous reply mean that nothing of the new one was heard', async () => {
  const c = call(); await c.start(); await c.say('Hello.'); await c.say('No.');
  await c.cut(c.texts()[1].slice(0, 60)); await c.say('Hmm.'); c.s.close();
  assert.equal(c.beats().at(-1), 'retell');
});

test('Indonesian calls get the same second chance', async () => {
  const c = call({ lang: 'id', style: 'free' });
  await c.start(); await c.say('Halo.'); await c.say('Tidak.'); await c.cut(''); await c.say('Hmm.'); c.s.close();
  assert.equal(c.beats().at(-1), 'retell');
  assert.match(c.texts().at(-1), /^(?:Eh, eh|Wah, wah|Sebentar)/);
  assert.match(c.texts().at(-1), /jahe sama garam/);
  for (const lang of ['en', 'id']) {
    const note = directorNote({ kind: 'retell', lang, trick: by('ginger-salt', lang), mood: 'nervous', round: 2 });
    assert.doesNotMatch(note, /undefined|null| {2}/); assert.ok(note.includes(by('ginger-salt', lang).pitch));
  }
});

test('the rules by themselves: without a word about what was heard, nothing changes', () => {
  const g = new Game({ lang: 'en' }); g.start(); g.onCallerTurn('Hello.'); g.onCallerTurn('No.');
  const s = g.onInterrupt('Never mind');
  assert.equal(s.tellAgain, undefined);
  assert.equal(g.onCallerTurn('Hmm.').kind, 'fluster');
});

test('someone who talks over every story is refusing: he gets two retellings, not four', async () => {
  const c = call(); await c.start(); await c.say('Hello.');
  for (let i = 0; i < 12 && !c.s.game.ended; i++) { await c.say('No.'); if (!c.s.game.ended) await c.cut(''); }
  c.s.close();
  assert.equal(c.beats().at(-1), 'concede');
  assert.equal(c.beats().filter((b) => b === 'retell').length, 2);
});

test('a cough stops him and no word follows: he does not stay silent for ever', async () => {
  const c = call({ config: { idleNudgeMs: 60_000, cutNudgeMs: 15 } });
  await c.start(); await c.say('Hello.'); await c.cut(c.texts().at(-1));
  await new Promise((r) => setTimeout(r, 60)); c.s.close();
  assert.equal(c.beats().at(-1), 'nudge');
});

test('speaker events: the wait after each turn is measured, and nothing else changes', async () => {
  let t = 1_000_000;
  const c = call({ now: () => t });
  const event = (name, value, after = 0) => { t += after; return c.s.handle({ type: 'info', name, value }); };
  await c.start(); await event('agentSpeaking', 'on', 400); await event('agentSpeaking', 'off', 5000);
  await event('clientSpeaking', 'on', 900); await event('clientSpeaking', 'off', 600);
  await event('clientSpeaking', 'on', 200); await event('clientSpeaking', 'off', 300); // a pause inside his sentence
  await c.say('Hello.'); await event('agentSpeaking', 'on', 1300);
  await event('agentSpeaking', 'off', 9000); await event('agentSpeaking', 'on', 100); // he said nothing in between
  await event('constructor', 'on'); await event('clientSpeaking', 'maybe'); await event('tokensPlayed', 'Hello');
  c.s.close();
  // His last line starts after the end was noted. The note must not change with it: the copy on disk does not either.
  await event('clientSpeaking', 'off'); await event('agentSpeaking', 'on', 200);
  assert.deepEqual(c.logs.find((l) => l.event === 'call_end').waitsMs, [1300]);
  assert.equal(c.logs.filter((l) => l.event === 'speaking').length, 11);
  assert.deepEqual(c.beats(), ['open', 'pitch']);
});
