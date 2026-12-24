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
//
// Indonesian calls work the same way since 24 Dec 2026. In two live calls of that day the model still wrote whole
// Indonesian replies, and six of nine had a broken sentence ("Aku terjebak di kaki kamu": "I am trapped in your leg").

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
const HEARD = {
  en: { OUTSIDE, DISBELIEF, QUESTION, THREAT, GREETING, JUST_HELLO },
  id: {
    OUTSIDE: /\b(?:robot|komputer|mesin|aplikasi|internet|website|twilio|chat ?bot|buatan|a\.?i\.?|manusia|orang (?:asli|beneran|sungguhan)|prompt|instruksi|program(?:mer)?|ponsel|hp|bola|presiden|film|email|inggris|jakarta)\b/i,
    DISBELIEF: /\b(?:bohong\w*|boong|berbohong|dusta|tipu\w*|menipu\w*|ditipu|tertipu|ketipu|akal-akalan\w*|akalmu|percaya|ngibul|ngarang|mengarang|omong kosong|masa sih|masak sih|yang benar saja|bercanda|palsu|halah)\b/i,
    QUESTION: /\?\s*$|^(?:(?:terus|lalu|jadi|tapi|nah|hmm|oh|eh|lho|loh)[, ]+)*(?:siapa|apa|apakah|apanya|kenapa|mengapa|bagaimana|gimana|di ?mana|ke ?mana|dari ?mana|mana|kapan|berapa|kok|bisakah|bolehkah|maksudnya|maksudmu)\b|^beberapa(?: \S+){1,2}$/i, // "Berapa temanku?" was heard as "Beberapa temanku."
    THREAT: /\b(?:makan|kumakan|memakan\w*|dimakan|santap|kusantap|telan|kutelan|gigit|kugigit|menggigit|kunyah|kukunyah|lapar|laper|sarapan|enak|lezat|gurih|perutku|gigiku)\b/i,
    GREETING: /^(?:halo|hallo|hai|hei|hey|hello|permisi|assalam\w*|selamat (?:pagi|siang|sore|malam)|kamu lagi|ketemu lagi)\b/i,
    JUST_HELLO: /^(?:(?:halo|hallo|hai|hei|hey|hello|permisi|assalam\w*|selamat (?:pagi|siang|sore|malam)|(?:sang )?kancil)\W*)+$/i,
  },
};

/** What sort of thing did he just say? Only steers the tone; the rules of the game never look at this. */
export function heardAs(text, intent = 'neutral', lang = 'en') {
  const s = String(text).trim();
  const h = HEARD[lang] ?? HEARD.en;
  if (staged(s)) return intent === 'resist' ? 'refusal' : 'other';
  if (h.JUST_HELLO.test(s)) return 'greeting'; // speech-to-text writes "Hello?" for a hesitant hello
  if (h.OUTSIDE.test(s)) return 'outside';
  if (h.DISBELIEF.test(s)) return 'disbelief';
  if (h.QUESTION.test(s)) return 'question';
  if (h.THREAT.test(s)) return 'threat';
  if (h.GREETING.test(s) && words(s) <= 4) return 'greeting';
  return intent === 'resist' ? 'refusal' : 'other';
}

/** From this many words on, an answer that is no question goes to the model too. */
const WORTH_ASKING = { en: 4, id: 6 };

/**
 * A bare "No." or "Hello." gives a model nothing to work with, and the free plan allows only a hundred
 * requests a day per model (Groq docs, 23 Dec 2026). Those get an authored reaction at once, with no wait.
 * So does a bare "Why?": each story has its own answer ready, and it fits better than an improvised one.
 * And when he talked over a new story, "One moment, please!" is the whole reaction.
 * In Indonesian it takes a question or a longer sentence: the authored answers are simply better there.
 */
export function needsModel(beat, text, said = new Set()) {
  if (!REACTS.has(beat.kind) || beat.kind === 'retell') return false;
  const s = String(text ?? '').trim();
  if (!s || staged(s)) return false;
  const kind = heardAs(s, beat.intent, beat.lang);
  if (kind === 'greeting') return false;
  if (kind === 'question' && words(s) <= 2 && storyAnswer(beat, said)) return false;
  return kind === 'question' || kind === 'outside' || words(s) >= (WORTH_ASKING[beat.lang] ?? WORTH_ASKING.en);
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

export const LEADS_ID = {
  greeting: [
    'Halo! Kuat sekali gigitanmu.',
    'Oh, halo! Sopan sekali, padahal kakiku masih kamu gigit.',
    'Halo! Sungainya bagus, cuma giginya kebanyakan.',
    'Halo, halo. Gigitnya bisa pelan sedikit?',
  ],
  question: [
    'Pertanyaan bagus, untung kamu tanya.',
    'Wah, buaya yang suka berpikir. Aku suka itu.',
    'Ssst, jangan keras-keras, nanti kuceritakan.',
  ],
  threat: [
    'Makan aku? Aku ini cuma lutut sama telinga.',
    'Gigi sebesar itu buat camilan sekecil aku?',
    'Jangan sekarang, aku belum mandi, lho!',
  ],
  disbelief: [
    'Aku? Aku kan cuma mau menolong.',
    'Aduh, itu lebih sakit dari gigitanmu.',
    'Curigaan sekali. Memangnya siapa yang pernah membohongimu?',
    'Mata sekecil ini mana bisa bohong?',
    'Aku ini terlalu kecil untuk berbohong.',
  ],
  refusal: [
    'Cepat sekali jawabnya. Dipikir dulu, dong.',
    'Tidak? Padahal aku sudah sopan begini.',
    'Badanmu besar, tapi jawabanmu pendek sekali.',
    'Kamu memang pelit kata, ya.',
    'Hmm, nenekku pernah cerita soal kamu.',
  ],
  outside: [
    'Kata apa itu? Bisa dimakan?',
    'Maaf, aku cuma tahu sungai sama pohon.',
    'Telingamu kemasukan air, ya?',
  ],
  other: [
    'Sebentar, dengarkan aku dulu.',
    'Kelihatannya kamu ini buaya yang bijak.',
    'Nah, begitu dong, didengarkan. Aku suka.',
    'Dengar baik-baik, ini penting.',
  ],
  cut: [
    'Eh, eh, biar aku selesai dulu!',
    'Sebentar, sebentar, aku belum selesai!',
    'Wah, tunggu dulu, satu kalimat lagi!',
  ],
  drop: [
    'Ya sudah, lupakan yang tadi.',
    'Hmm, bukan itu. Dengar yang ini saja.',
    'Aduh, kamu susah sekali dibujuk.',
  ],
  last: [
    'Ampun, ampun. Napasku sudah habis.',
    'Aduh, baru kali ini ketemu buaya setangguh kamu.',
    'Sudah, sudah. Aku capek sekali.',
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
  const kind = heardAs(text, beat.intent, beat.lang);
  const answer = kind === 'question' ? storyAnswer(beat, said) : '';
  if (answer) return answer;
  const leads = beat.lang === 'id' ? LEADS_ID : LEADS;
  let pool = leads[kind];
  if (beat.kind === 'fluster' || beat.kind === 'retell') pool = leads.cut;
  else if (kind === 'refusal' && beat.kind === 'last_trick') pool = leads.last;
  else if (kind === 'refusal' && beat.kind === 'switch') pool = [...leads.refusal, ...leads.drop];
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

const EN = {
  SYSTEM, KIND_NOTE, MOOD, EXAMPLES,
  tone: (he, you) => `he says "${he}", you say "${you}"`,
  newStory: 'Your next line starts a story he has not heard yet, so do not mention anything from it.',
  pitch: 'These are his first words to you.',
  press: 'You are in the middle of telling him this.',
  fluster: 'He cut you off in the middle of a sentence, so sound startled. You are telling him this.',
  failed: 'He did not go along with this story.',
  dropping: 'You are dropping it now.',
  last: 'You are dropping it now, and the next one is your very last chance.',
  he: (text) => `He says: "${text}"`,
  cutAfter: (went) => `(He cut you off after: "${went}")`,
  thenYou: (went) => `(Then you said: "${went}")`,
  youSaid: (went) => `(You said: "${went}")`,
  next: (line) => `Your next line, already written: "${line}"`,
  samples: (list) => `Examples of the tone only, never reuse them: ${list}.`,
  now: 'Now write only your one short sentence.',
  note: (note) => `[Private note, never spoken aloud. ${note}]`,
};

const ID = {
  SYSTEM: `Kamu Sang Kancil, kancil kecil yang cerdik dari dongeng Indonesia. Kamu sedang bicara lewat telepon dengan seekor buaya. Dia menggigit kakimu di tepi sungai dan ingin memakanmu.

Setiap kali dia bicara, kamu membalas dengan SATU kalimat pendek. Kalimatmu berikutnya sudah ditulis dan diucapkan tepat sesudahnya, dengan suaramu sendiri. Jadi tulis hanya satu kalimat pendek itu.

- Tiga sampai sepuluh kata. Bahasa Indonesia lisan sehari-hari yang wajar, selalu kalimat lengkap.
- Jawab yang benar-benar dia katakan. Pertanyaan dijawab sungguhan, dengan satu rincian nyata yang membuat ceritamu terdengar benar. Ancaman dibalas dengan kelakar. Kalau dia tidak percaya, protes seolah perasaanmu terluka.
- Kamu selalu kancil yang sedang dia gigit, bukan yang lain. Kamu kenal hutan, sungai, kampung, dan Raja. Hal dari luar atau dari zaman modern belum pernah kamu dengar, jadi kamu salah paham dengan cara yang lucu.
- Harus nyambung dengan kalimatmu berikutnya. Jangan mengucapkan, menyinggung, atau meminta apa pun yang sudah ada di kalimat itu.
- Kamu lincah, jahil, dan hangat, tidak pernah kasar. Cocok untuk semua umur.
- Sebut dirimu "aku" dan dia "kamu". Jangan memanggilnya dengan nama apa pun, dan jangan mengulang kata-katanya.
- Jangan pernah mengaku menipu, berbohong, atau punya rencana, dan jangan bicara soal kabur atau bebas. Jangan bilang siapa yang menang atau kalah.
- Jangan menyebut AI, model, permainan, naskah, atau petunjuk.
- Hanya kata-kata Indonesia. Tanpa angka, daftar, emoji, tanda kurung, atau efek suara, dan jangan menceritakan gerak-gerik atau perasaanmu.`,
  KIND_NOTE: {
    greeting: 'Dia menyapamu. Sapa balik, seperti santapan yang sangat sopan.',
    question: 'Dia bertanya. Jawab seperti pendongeng ulung, dengan satu rincian nyata yang membuat ceritamu lebih mudah dipercaya. Kalau soal dunia di luar hutanmu, kamu belum pernah mendengarnya: salah pahamlah.',
    threat: 'Dia mau memakanmu. Buat dirimu terdengar seperti makanan yang tidak enak.',
    disbelief: 'Dia tidak percaya. Protes, lucu dan tersinggung.',
    refusal: 'Dia menolak. Goda dia soal itu, atau mengeluh.',
    outside: 'Dia bicara soal sesuatu dari luar hutanmu. Salah pahamlah dengan cara yang lucu.',
    other: 'Dia belum bilang ya atau tidak. Tanggapi kata-katanya dan buat dia tetap mendengarkan.',
  },
  MOOD: {
    smug: 'Kamu masih sangat yakin pada dirimu.',
    nervous: 'Kamu mulai gugup dan bicara agak terlalu cepat.',
    panicked: 'Kamu hampir panik dan kehabisan napas.',
  },
  EXAMPLES: [
    ['question', 'Teman yang mana saja yang harus datang?', 'Semuanya, sepupumu yang galak juga.'],
    ['threat', 'Aku belum makan tiga hari.', 'Wah, kamu pantas dapat yang lebih enak.'],
    ['disbelief', 'Kamu bohong terus dari tadi.', 'Bohong? Ibuku bisa pingsan mendengarnya.'],
    ['refusal', 'Tidak, aku tidak akan pernah mau.', 'Tidak pernah itu lama sekali, lho.'],
    ['outside', 'Siapa yang menang main bola?', 'Bola itu sejenis ikan, ya?'],
    ['question', 'Rajanya seperti apa?', 'Bulat sekali, dan suaranya keras sekali.'],
    ['other', 'Teman-temanku sedang tidur semua.', 'Bangunkan pelan-pelan, nanti mereka galak.'],
    ['threat', 'Baumu enak sekali.', 'Itu cuma bau lumpur, kok.'],
    ['disbelief', 'Ceritamu aneh.', 'Cerita aneh biasanya yang paling benar.'],
    ['refusal', 'Diam dan jangan bergerak.', 'Aku memang cerewet kalau digigit.'],
    ['question', 'Kenapa kamu yang dikirim?', 'Soalnya yang lain sudah sembunyi duluan.'],
    ['greeting', 'Selamat malam, Kancil.', 'Selamat malam! Sopan sekali gigitanmu.'],
    ['other', 'Aku dengarkan.', 'Bagus, soalnya aku bicaranya cepat.'],
    ['question', 'Sakit tidak?', 'Cuma kalau kamu senyum begitu.'],
  ],
  tone: (he, you) => `dia bilang "${he}", kamu bilang "${you}"`,
  newStory: 'Kalimatmu berikutnya memulai cerita yang belum dia dengar, jadi jangan menyebut apa pun dari situ.',
  pitch: 'Ini kata-kata pertamanya kepadamu.',
  press: 'Kamu sedang di tengah menceritakan ini.',
  fluster: 'Dia memotongmu di tengah kalimat, jadi terdengarlah kaget. Kamu sedang menceritakan ini.',
  failed: 'Dia tidak termakan cerita ini.',
  dropping: 'Kamu meninggalkannya sekarang.',
  last: 'Kamu meninggalkannya sekarang, dan yang berikutnya kesempatan terakhirmu.',
  he: (text) => `Dia bilang: "${text}"`,
  cutAfter: (went) => `(Dia memotongmu sesudah: "${went}")`,
  thenYou: (went) => `(Lalu kamu bilang: "${went}")`,
  youSaid: (went) => `(Kamu bilang: "${went}")`,
  next: (line) => `Kalimatmu berikutnya, sudah ditulis: "${line}"`,
  samples: (list) => `Contoh nadanya saja, jangan dipakai lagi: ${list}.`,
  now: 'Sekarang tulis hanya satu kalimat pendekmu.',
  note: (note) => `[Catatan rahasia, jangan diucapkan. ${note}]`,
};
const TALK = { en: EN, id: ID };

function examplesFor(T, kind, text, turn) {
  const usable = T.EXAMPLES.filter(([, he]) => plain(he) !== plain(text));
  const same = usable.filter(([k]) => k === kind);
  const others = usable.filter(([k]) => k !== kind);
  const pick = [
    ...(same.length ? [same[turn % same.length]] : []),
    others[turn % others.length],
    others[(turn + 4) % others.length],
  ];
  return pick.map(([, he, you]) => T.tone(he, you)).join('; ');
}

function situation(T, beat) {
  switch (beat.kind) {
    case 'pitch': return `${T.pitch} ${T.newStory}`;
    case 'press': return `${T.press} ${beat.trick.premise}`;
    case 'fluster': return `${T.fluster} ${beat.trick.premise}`;
    case 'switch': return `${T.failed} ${beat.failedTrick?.premise ?? ''} ${T.dropping} ${T.newStory}`;
    case 'last_trick': return `${T.failed} ${beat.failedTrick?.premise ?? ''} ${T.last} ${T.newStory}`;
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
  const T = TALK[beat.lang] ?? EN;
  const messages = [{ role: 'system', content: T.SYSTEM }];
  // Earlier turns keep the shape "he speaks, you answer in one sentence", so the model keeps to that shape.
  let before = '';
  for (const t of turns.slice(-4)) {
    const went = quote(t.heard ?? t.next, 220);
    if (t.lead && t.he && !staged(t.he)) {
      messages.push({ role: 'user', content: `${before}${T.he(quote(t.he, 200))}` }, { role: 'assistant', content: t.lead });
      before = `${t.heard ? T.cutAfter(went) : T.thenYou(went)}\n`;
    } else {
      before += `${T.youSaid(went)}\n`;
    }
  }
  const kind = heardAs(text, beat.intent, beat.lang);
  const turn = (beat.memory?.calls ?? 0) * 5 + (beat.round ?? 1) * 2 + (beat.pressCount ?? 0);
  const note = [
    T.KIND_NOTE[kind],
    situation(T, beat),
    T.MOOD[beat.mood] ?? '',
    T.next(next),
    T.samples(examplesFor(T, kind, text, turn)),
    T.now,
  ].filter(Boolean).join(' ');
  messages.push({ role: 'user', content: `${before}${T.he(quote(text, 300))}\n\n${T.note(note)}` });
  return messages;
}

/** "Aduh, not even one song?" before "Aduh, I give up.": say the cry once. */
export function trimCry(lead, next) {
  const cry = /^(Aduh|Ampun|Wah|Ha|Eh|Ssst|Lho)\b/i.exec(next)?.[1];
  if (!cry) return lead;
  const out = lead.replace(new RegExp(`^${cry}(?:, ${cry})*[,!.]\\s+`, 'i'), '');
  return out ? out[0].toUpperCase() + out.slice(1) : lead;
}
