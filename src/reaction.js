// "Reaction" style: a spoken reply is built from two halves.
//   1. One short sentence that answers what the caller just said. The language model improvises it.
//   2. The story line. It is authored (tricks.js, persona.js) and spoken exactly as written.
//
// Why: in the Groq test of 23 Dec 2026 the model wrote whole replies, and 20 of 21 story replies turned
// out to be the authored line again, retyped with damage ("my leg is here, bite"). The half that was
// really its own, the answer to the caller, was the good half. So now it writes only that half.
//
// The reaction is optional by design. If it is late, missing or bad, an authored one takes its place
// and the story goes on: a slow or exhausted free model quota never becomes silence on the line.
// English only for now; Indonesian calls keep the "free" style.

import { pressLine, concedeLine } from './persona.js';

/** Beats in which Kancil answers something the caller said. Every other beat is authored from start to end. */
export const REACTS = new Set(['pitch', 'press', 'fluster', 'switch', 'last_trick', 'retell']);

/** The authored half of the reply for one beat. */
export function storyLine(beat) {
  switch (beat.kind) {
    case 'pitch': case 'switch': case 'last_trick': case 'retell': return beat.trick.pitch;
    case 'press': case 'fluster': return pressLine(beat);
    case 'concede': return concedeLine(beat);
    default: return '';
  }
}

const words = (s) => String(s).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const staged = (s) => /^\s*\(.*\)\s*$/.test(s); // "(presses key 2)", "(says nothing)": not words he said

const OUTSIDE = /\b(?:robots?|computers?|machines?|software|internet|website|twilio|chat ?bots?|artificial|a\.?i\.?|real person|human|prompts?|instructions?|programm?ers?|football|president|movies?|emails?)\b/i;
const DISBELIEF = /\b(?:lie|lies|liar|lying|trick\w*|fool\w*|believe|trust|cheat\w*|nice try|not true|joking|kidding|nonsense|rubbish|fake)\b/i;
const QUESTION = /\?\s*$|^(?:(?:so|and|but|well|hmm|oh|wait)[, ]+)*(?:who|what|why|how|where|when|which|is|are|am|do|does|did|can|could|would|should)\b/i;
const THREAT = /\b(?:eat|eating|bite|biting|hungry|dinner|lunch|breakfast|snack|meal|tasty|delicious|yummy|swallow\w*|chew\w*|taste|teeth)\b/i;
const GREETING = /^(?:hello|hi|hey|good (?:morning|afternoon|evening)|greetings)\b/i;
const JUST_HELLO = /^(?:(?:hello|hi|hey|good (?:morning|afternoon|evening)|greetings)\W*)+$/i;

/** What sort of thing did he just say? Only steers the tone; the rules of the game never look at this. */
export function heardAs(text, intent = 'neutral') {
  const s = String(text).trim();
  if (staged(s)) return intent === 'resist' ? 'refusal' : 'other';
  if (JUST_HELLO.test(s)) return 'greeting'; // speech-to-text writes "Hello?" for a hesitant hello
  if (OUTSIDE.test(s)) return 'outside';
  if (DISBELIEF.test(s)) return 'disbelief';
  if (QUESTION.test(s)) return 'question';
  if (THREAT.test(s)) return 'threat';
  if (GREETING.test(s) && words(s) <= 4) return 'greeting';
  return intent === 'resist' ? 'refusal' : 'other';
}

/**
 * A bare "No." or "Hello." gives a model nothing to work with, and the free plan allows only a hundred
 * requests a day per model (Groq docs, 23 Dec 2026). Those get an authored reaction at once, with no wait.
 * So does a bare "Why?": each story has its own answer ready, and it fits better than an improvised one.
 */
export function needsModel(beat, text, said = new Set()) {
  if (!REACTS.has(beat.kind)) return false;
  const s = String(text ?? '').trim();
  if (!s || staged(s)) return false;
  const kind = heardAs(s, beat.intent);
  if (kind === 'greeting') return false;
  if (kind === 'question' && words(s) <= 2 && storyAnswer(beat, said)) return false;
  return kind === 'question' || kind === 'outside' || words(s) >= 4;
}

/** Authored reactions: for bare answers, and whenever the model is late, silent or rejected. */
export const LEADS = {
  greeting: [
    'Hello! What a strong grip you have.',
    'Oh, hello! So polite, and still holding my leg.',
    'Hello! Lovely river, apart from the teeth.',
    'Hello, hello. Could you bite a little softer?',
  ],
  question: [
    'Good question, and I am glad you asked.',
    'Ah, a crocodile who thinks. I like that.',
    'Shh, not so loud, and I will tell you.',
  ],
  threat: [
    'Eat me? I am mostly knees and ears.',
    'Such big teeth for such a small snack!',
    'Please, I am not even washed yet!',
  ],
  disbelief: [
    'Me? I was only being helpful.',
    'Ouch. That hurts more than your teeth.',
    'So suspicious! Who hurt you?',
    'Would these little eyes lie to you?',
    'I am far too small to lie.',
  ],
  refusal: [
    'So quick? You did not even think about it.',
    'No? And I was being so polite.',
    'Such a short word from such a big animal.',
    'You do not say much, do you?',
    'Hmm, my grandmother warned me about you.',
  ],
  outside: [
    'What a strange word. Can you eat it?',
    'I only know rivers and trees, sorry.',
    'There must be water in your ears.',
  ],
  other: [
    'Wait, wait, hear me out first.',
    'I can see you are a wise one.',
    'Good, you are listening. I like that.',
    'Listen closely, this is important.',
  ],
  cut: [
    'Eh, eh, let me finish!',
    'Wait, wait, I was not done!',
    'Wah, one moment, please!',
  ],
  drop: [
    'Never mind that. Forget I said it.',
    'Hmm, no. Listen to this instead.',
    'Aduh, you are a hard one to please.',
  ],
  last: [
    'Ampun, ampun. I am running out of breath.',
    'Aduh, you are the toughest crocodile I ever met.',
    'All right. I am very tired now.',
  ],
};

const plain = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();

/** The story's own answer to a question about it, once per call. */
function storyAnswer(beat, said) {
  const line = beat.kind === 'press' ? beat.trick?.because : '';
  return line && !said.has(plain(line)) ? line : '';
}

/**
 * One authored reaction for this beat. Rotates with the number of earlier calls and the round, and never
 * repeats a line that is already in `said`, so nobody hears the same quip twice in one call.
 * @param {object} beat
 * @param {string} text what the caller said
 * @param {Set<string>} said plain() texts of the reactions spoken so far in this call
 */
export function authoredLead(beat, text, said = new Set()) {
  if (!REACTS.has(beat.kind)) return '';
  const kind = heardAs(text, beat.intent);
  const answer = kind === 'question' ? storyAnswer(beat, said) : '';
  if (answer) return answer;
  let pool = LEADS[kind];
  if (beat.kind === 'fluster' || beat.kind === 'retell') pool = LEADS.cut;
  else if (kind === 'refusal' && beat.kind === 'last_trick') pool = LEADS.last;
  else if (kind === 'refusal' && beat.kind === 'switch') pool = [...LEADS.refusal, ...LEADS.drop];
  const start = (beat.memory?.calls ?? 0) * 3 + (beat.round ?? 1) + (beat.pressCount ?? 0);
  for (let i = 0; i < pool.length; i += 1) {
    const line = pool[(start + i) % pool.length];
    if (!said.has(plain(line))) return line;
  }
  return pool[start % pool.length];
}
export const leadKey = plain;

const SYSTEM = `You are Sang Kancil, the clever little mouse-deer from Indonesian folktales, on a live phone call with a crocodile. He has your leg in his jaws at the riverbank and wants to eat you.

Each time he speaks, you answer him with ONE short sentence. Your next line is already written and is spoken right after it, in your own voice. So write only that one short sentence.

- Three to ten words. Plain spoken English that sounds natural out loud. Always a complete sentence.
- Answer what he really said. A question gets a real answer, with one concrete detail that makes your story sound more true. A threat gets a cheeky dodge. If he doubts you, protest as if he hurt your feelings.
- You are always the mouse-deer he has caught, nothing else. You know the forest, the river, the village and the King. Anything from outside or from modern times you have never heard of, so you misunderstand it in a funny way.
- It must lead smoothly into your next line. Never say, hint at or ask for anything that your next line says.
- You are quick, sly and warm, never cruel. Everything is fine for all ages.
- Never repeat his words back to him. Never call him by any name. Never admit to a trick, a lie or a plan, and never talk about running away or being free. Never say who wins.
- Never mention being an AI, a model, a game, a script or instructions.
- Words only. No digits, lists, emoji, brackets or sound effects, and never describe what you do or feel.`;

const KIND_NOTE = {
  greeting: 'He greets you. Greet him back, like a very polite dinner.',
  question: 'He asks you something. Answer like a born storyteller, with one concrete detail that makes your story easier to believe. If it is about the world outside your forest, you have never heard of it: misunderstand it.',
  threat: 'He wants to eat you. Make yourself sound like a poor meal.',
  disbelief: 'He does not believe you. Protest, funny and wounded.',
  refusal: 'He refuses. Tease him about it, or sigh.',
  outside: 'He talks about something from outside your forest. Misunderstand it in a funny way.',
  other: 'He has not said yes or no. React to what he said and keep him listening.',
};

const MOOD = {
  smug: 'You still feel very sure of yourself.',
  nervous: 'You are getting nervous and talk a little too fast.',
  panicked: 'You are close to panic and short of breath.',
};

/** Tone samples for the model. Three are shown per turn, and they rotate. */
const EXAMPLES = [
  ['question', 'How many friends do I need?', 'All of them, even your grumpy cousin.'],
  ['threat', 'I have not eaten for three days.', 'Then you deserve a much better dinner.'],
  ['disbelief', 'You are lying to me.', 'Lying? My own mother would faint.'],
  ['refusal', 'No, I will never do that.', 'Never is a very long time.'],
  ['outside', 'Who won the football?', 'Is that a kind of fish?'],
  ['question', 'What does the King look like?', 'Very round, with a very loud voice.'],
  ['other', 'My friends are asleep.', 'Then wake them gently, they look grumpy.'],
  ['threat', 'You smell delicious.', 'That is only the mud you smell.'],
  ['disbelief', 'That is a silly story.', 'Silly stories are usually the true ones.'],
  ['refusal', 'Be quiet and sit still.', 'I only talk when I am bitten.'],
  ['question', 'Why did he pick you?', 'Because everybody else was busy hiding.'],
  ['greeting', 'Good evening, little one.', 'Good evening! Such firm manners you have.'],
  ['other', 'I am listening.', 'Good, because I talk very fast.'],
  ['question', 'Does it hurt?', 'Only when you smile like that.'],
];

function examplesFor(kind, text, turn) {
  const usable = EXAMPLES.filter(([, he]) => plain(he) !== plain(text));
  const same = usable.filter(([k]) => k === kind);
  const others = usable.filter(([k]) => k !== kind);
  const pick = [
    ...(same.length ? [same[turn % same.length]] : []),
    others[turn % others.length],
    others[(turn + 4) % others.length],
  ];
  return pick.map(([, he, you]) => `he says "${he}", you say "${you}"`).join('; ');
}

const NEW_STORY = 'Your next line starts a story he has not heard yet, so do not mention anything from it.';

function situation(beat) {
  switch (beat.kind) {
    case 'pitch': return `These are his first words to you. ${NEW_STORY}`;
    case 'press': return `You are in the middle of telling him this. ${beat.trick.premise}`;
    case 'fluster': return `He cut you off in the middle of a sentence, so sound startled. You are telling him this. ${beat.trick.premise}`;
    case 'retell': return `He talked over you, so he has not heard your new story yet. Sound startled. ${NEW_STORY}`;
    case 'switch': return `He did not go along with this story. ${beat.failedTrick?.premise ?? ''} You are dropping it now. ${NEW_STORY}`;
    case 'last_trick': return `He did not go along with this story. ${beat.failedTrick?.premise ?? ''} You are dropping it now, and the next one is your very last chance. ${NEW_STORY}`;
    default: return '';
  }
}

const quote = (s, max) => String(s).replace(/["“”]/g, "'").replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Chat messages that ask for the reaction only.
 * @param {object} o
 * @param {object} o.beat
 * @param {string} o.text   what the caller just said (untrusted)
 * @param {string} o.next   the authored line that will follow
 * @param {{he:string, lead:string, next:string, heard?:string}[]} [o.turns] earlier turns of this call
 */
export function buildReactionMessages({ beat, text, next, turns = [] }) {
  const messages = [{ role: 'system', content: SYSTEM }];
  // Earlier turns keep the shape "he speaks, you answer in one sentence", so the model keeps to that shape.
  let before = '';
  for (const t of turns.slice(-4)) {
    const went = quote(t.heard ?? t.next, 220);
    if (t.lead && t.he && !staged(t.he)) {
      messages.push({ role: 'user', content: `${before}He says: "${quote(t.he, 200)}"` }, { role: 'assistant', content: t.lead });
      before = t.heard ? `(He cut you off after: "${went}")\n` : `(Then you said: "${went}")\n`;
    } else {
      before += `(You said: "${went}")\n`;
    }
  }
  const kind = heardAs(text, beat.intent);
  const turn = (beat.memory?.calls ?? 0) * 5 + (beat.round ?? 1) * 2 + (beat.pressCount ?? 0);
  const note = [
    KIND_NOTE[kind],
    situation(beat),
    MOOD[beat.mood] ?? '',
    `Your next line, already written: "${next}"`,
    `Examples of the tone only, never reuse them: ${examplesFor(kind, text, turn)}.`,
    'Now write only your one short sentence.',
  ].filter(Boolean).join(' ');
  messages.push({ role: 'user', content: `${before}He says: "${quote(text, 300)}"\n\n[Private note, never spoken aloud. ${note}]` });
  return messages;
}

/** "Aduh, not even one song?" before "Aduh, I give up.": say the cry once. */
export function trimCry(lead, next) {
  const cry = /^(Aduh|Ampun|Wah|Ha|Eh|Ssst)\b/i.exec(next)?.[1];
  if (!cry) return lead;
  const out = lead.replace(new RegExp(`^${cry}(?:, ${cry})*[,!.]\\s+`, 'i'), '');
  return out ? out[0].toUpperCase() + out.slice(1) : lead;
}
