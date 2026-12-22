// FROZEN copy of src/intent.js as of 12 Dec 2026 (stage 1). Used only to measure accuracy before vs after.
// Deterministic caller-intent classifier, English and Indonesian.
// Deliberately simple and testable: the game outcome never depends on what the
// LLM "feels" the caller meant.

const WORDS = {
  en: {
    resist: [
      'no', 'nope', 'never', 'liar', 'lie', 'lies', 'lying', 'trick', 'tricks', 'nice try', 'not falling',
      "don't believe", 'do not believe', 'eat you', 'bite', 'dinner', 'shut up', 'nonsense', 'fake',
      "won't", 'will not', "can't fool", 'cannot fool', 'not letting', "i'm not", 'i am not', 'not going to', 'refuse',
    ],
    agree: [
      'yes', 'yeah', 'yep', 'okay', 'ok', 'sure', 'fine', 'alright', 'all right', 'deal', 'go ahead',
      'let you go', 'letting you go', 'release you', 'set you free', 'you are free', "you're free", 'i agree', 'i believe you',
      'good idea', 'makes sense',
    ],
  },
  id: {
    resist: [
      'tidak', 'tak', 'nggak', 'ngga', 'gak', 'ga', 'enggak', 'ogah', 'bohong', 'pembohong', 'dusta', 'tipu', 'tipuan',
      'menipu', 'menipuku', 'jangan', 'kumakan', 'makan kamu', 'memakanmu', 'gigit', 'kugigit', 'diam', 'omong kosong',
      'mustahil', 'palsu', 'bukan', 'no', 'nope', 'menolak', 'tolak', 'mana mungkin',
    ],
    agree: [
      'ya', 'iya', 'yoi', 'oke', 'ok', 'okay', 'baik', 'baiklah', 'boleh', 'silakan', 'silahkan', 'setuju', 'yes',
      'kulepas', 'kulepaskan', 'aku lepas', 'aku lepaskan', 'kamu bebas', 'pergilah', 'aku percaya', 'percaya',
      'ide bagus', 'masuk akal', 'benar juga',
    ],
  },
};

const norm = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const has = (hay, phrase) => hay.includes(` ${phrase} `);

/**
 * @param {string} text  what the caller said
 * @param {object} [trick] localized trick (see tricks.js localize()); its fallPhrases count as agreement
 * @param {'en'|'id'} [lang]
 * @returns {'fall'|'resist'|'neutral'}
 */
export function classifyIntent(text, trick, lang = 'en') {
  const t = norm(text);
  if (t.trim() === '') return 'neutral';
  const w = WORDS[lang] ?? WORDS.en;
  if (w.resist.some((p) => has(t, p))) return 'resist'; // refusal always wins over a stray "okay"
  const fall = w.agree.some((p) => has(t, p)) || (trick?.fallPhrases ?? []).some((p) => has(t, norm(p).trim()));
  return fall ? 'fall' : 'neutral';
}

/** Keypad shortcut: 1 = go along with Kancil, 2 = refuse. Anything else is neutral. */
export function classifyDigit(digit) {
  if (digit === '1') return 'fall';
  if (digit === '2') return 'resist';
  return 'neutral';
}

const ID_MARKERS = [
  'aku', 'saya', 'kamu', 'kau', 'tidak', 'nggak', 'gak', 'enggak', 'iya', 'ya', 'yang', 'dan', 'itu', 'ini', 'apa', 'siapa',
  'mau', 'bisa', 'sudah', 'belum', 'jangan', 'bohong', 'makan', 'lepas', 'kancil', 'buaya', 'halo', 'hai', 'dong', 'sih',
  'kok', 'deh', 'saja', 'aja', 'juga', 'lagi', 'dengan', 'untuk', 'dari', 'ke', 'di', 'oke', 'baik', 'boleh', 'kenapa',
  'bagaimana', 'gimana', 'kalau', 'tapi', 'karena', 'ada', 'tak', 'kumakan', 'percaya', 'tipu',
];
const EN_MARKERS = [
  'i', 'you', 'the', 'a', 'is', 'are', 'am', 'not', 'no', 'yes', 'what', 'who', 'why', 'how', 'do', "don't", 'will', "won't",
  'my', 'your', 'me', 'it', 'that', 'this', 'and', 'to', 'of', 'let', 'go', 'eat', 'liar', 'okay', 'fine', 'hello', 'hi',
  'nice', 'try', 'believe', 'trick',
];

/**
 * Tiny language guess for the caller's first utterance.
 * @param {string} text
 * @param {string} [sttLang] the BCP-47 `lang` field Conversation Relay may attach to a prompt
 * @returns {'en'|'id'|null} null when there is not enough evidence
 */
export function detectLang(text, sttLang) {
  const words = norm(text).trim().split(' ').filter(Boolean);
  let id = 0;
  let en = 0;
  for (const w of words) {
    if (ID_MARKERS.includes(w)) id += 1;
    if (EN_MARKERS.includes(w)) en += 1;
  }
  if (id !== en) return id > en ? 'id' : 'en';
  // Tie or no evidence in the words: fall back to the speech-to-text language tag, if any.
  // (With a fixed transcriptionLanguage Twilio just echoes the configured language, so the words come first.)
  return normalizeLang(sttLang);
}

/** Normalise "id", "id-ID", "ID", "indonesian", "en-US"... to 'en' | 'id' | null. */
export function normalizeLang(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (s === 'indonesian' || s === 'indonesia' || s === 'bahasa') return 'id';
  if (s === 'english') return 'en';
  const p = s.split(/[-_]/)[0];
  return p === 'id' || p === 'en' ? p : null;
}
