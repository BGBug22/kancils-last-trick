// Make LLM text safe to hand to a text-to-speech engine, and cut it into short sentences.

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/gu;

const ONES = {
  en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'],
  id: ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas',
    'dua belas', 'tiga belas', 'empat belas', 'lima belas', 'enam belas', 'tujuh belas', 'delapan belas', 'sembilan belas'],
};
const TENS = {
  en: ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'],
  id: ['', '', 'dua puluh', 'tiga puluh', 'empat puluh', 'lima puluh', 'enam puluh', 'tujuh puluh', 'delapan puluh', 'sembilan puluh'],
};

/** 0-99 as spoken words, so "count to 10" is never read as digits. Bigger numbers are left for the voice. */
function numberWords(n, lang) {
  if (n < 20) return ONES[lang][n];
  const rest = n % 10;
  return TENS[lang][Math.floor(n / 10)] + (rest ? ` ${ONES[lang][rest]}` : '');
}

const capFirst = (s) => s.replace(/^([^A-Za-z]*)([a-z])/, (_, pre, c) => pre + c.toUpperCase());

/**
 * English safety net: the caller is "Mister Crocodile" in English (never
 * "Pak Buaya", and never "Mr.", whose dot the sentence splitter would read
 * as the end of a sentence). Applied before splitting in English sessions.
 */
export function normalizeEnglishAddress(text) {
  return String(text)
    .replace(/\bMr\.?\s+Crocodile\b/gi, 'Mister Crocodile')
    .replace(/\bPak Buaya\b/gi, 'Mister Crocodile');
}

export function sanitizeForSpeech(text, lang = 'en') {
  const l = lang === 'id' ? 'id' : 'en';
  return capFirst(String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')                              // **bold** keeps its words
    .replace(/\*[^*\n]{1,60}\*/g, ' ')                                 // *sighs* style stage directions
    .replace(/\([^)\n]{1,60}\)|\[[^\]\n]{1,60}\]/g, ' ')                // (laughs) [pause]
    .replace(/[*_#`~>|]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(EMOJI, '')
    .replace(/[“”"]/g, '')                                             // a voice should not say "quote"
    .replace(/[‘’]/g, "'")
    .replace(/[\u2010\u2011]/g, '-')                                    // typographic hyphens
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\s*(?:…|\.{3,})\s*(?=\S)/g, ', ')                       // "aku… aku… mau" -> "aku, aku, mau"
    .replace(/…|\.{3,}/g, '.')
    .replace(/\s*&\s*/g, l === 'id' ? ' dan ' : ' and ')
    .replace(/(\d)\s*%/g, l === 'id' ? '$1 persen' : '$1 percent')
    .replace(/\b\d{1,2}\b/g, (m) => numberWords(Number(m), l))
    .replace(/[;:=+/$\\^]/g, ', ')                                     // symbols a voice would spell out
    .replace(/\b[A-Z]{3,}\b/g, (w) => w[0] + w.slice(1).toLowerCase()) // shouting reads as spelling: "PAK" -> "Pak"
    // a model loop ("I sing, I sing, I sing") is not acting; two repeats are, three are a loop
    .replace(/\b(\w+ \w+)(,\s*\1\b){2,}/gi, '$1, $1')
    .replace(/\b(?!la\b|ha\b|hop\b)(\w{3,})([,\s]+\1\b){3,}/gi, '$1, $1')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,!?])/g, '$1')
    .replace(/,{2,}/g, ',')
    .replace(/^[,;: ]+/, '')
    .trim());
}

/** A comma-chained sentence longer than one breath becomes two sentences at the middle comma. */
function splitLong(sentence) {
  const words = sentence.split(/\s+/).filter(Boolean);
  if (words.length <= 20) return [sentence];
  let best = -1;
  let bestDist = Infinity;
  words.forEach((w, i) => {
    if (!w.endsWith(',') || i < 4 || i > words.length - 5) return;
    const dist = Math.abs(i - words.length / 2);
    if (dist < bestDist) { bestDist = dist; best = i; }
  });
  if (best < 0) return [sentence];
  const first = `${words.slice(0, best + 1).join(' ').replace(/,$/, '')}.`;
  const rest = capFirst(words.slice(best + 1).join(' '));
  return [...splitLong(first), ...splitLong(rest)];
}

/** Incremental splitter: feed streamed chunks, get back complete sentences. */
export class SentenceSplitter {
  constructor(lang = 'en', { englishAddress = false } = {}) { this.buf = ''; this.lang = lang === 'id' ? 'id' : 'en'; this.englishAddress = englishAddress && this.lang === 'en'; }
  push(chunk) {
    this.buf += chunk;
    let hold = '';
    if (this.englishAddress) {
      // Hold a possible partial address at the buffer end ("Mr", "Mr. Croco",
      // "Pak Buay") until the next chunk decides it, so it can be normalised
      // whole instead of being split at the dot in "Mr.".
      const m = this.buf.match(/(?:\bMr\.(?:\s+(?:C|Cr|Cro|Croc|Croco|Crocod|Crocodi|Crocodil)?)?|\bMr|\bPak(?:\s+(?:B|Bu|Bua|Buay)?)?|\bMister(?:\s+(?:C|Cr|Cro|Croc|Croco|Crocod|Crocodi|Crocodil)?)?)$/i);
      if (m) { hold = m[0]; this.buf = this.buf.slice(0, -hold.length); }
      this.buf = normalizeEnglishAddress(this.buf);
    }
    const out = [];
    // lazy: skips over punctuation that is not followed by a space ("3.5", "!**")
    const re = /[\s\S]*?[.!?]+["')*_]*(?=\s)/y;
    let idx = 0;
    for (;;) {
      re.lastIndex = idx;
      const m = re.exec(this.buf);
      if (!m) break;
      out.push(m[0]);
      idx = re.lastIndex;
    }
    this.buf = this.buf.slice(idx) + hold;
    return out.map((s) => sanitizeForSpeech(s, this.lang)).filter(Boolean).flatMap(splitLong);
  }
  flush() {
    if (this.englishAddress) this.buf = normalizeEnglishAddress(this.buf);
    const rest = sanitizeForSpeech(this.buf, this.lang);
    this.buf = '';
    return rest ? splitLong(rest) : [];
  }
}

// Kancil says "aku" and "kamu". If the model slips into another register, fix the word before it is spoken.
// Whole words only, so "kaum", "pisau" or "Andai" are never touched.
const ID_PRONOUNS = [
  [/\b[Ss]aya\b/g, 'aku'], [/\b[Gg]u[ea]\b/g, 'aku'], [/\b[Hh]amba\b/g, 'aku'],
  [/\bAnda\b/g, 'kamu'], [/\b(?:[Ee]ng)?[Kk]au\b/g, 'kamu'], [/\b[Ll][ou]\b/g, 'kamu'],
];

/** @param {string} sentence one sentence about to be spoken in Indonesian */
export function harmonizeIndonesian(sentence) {
  let out = String(sentence);
  for (const [re, to] of ID_PRONOUNS) out = out.replace(re, to);
  // Seen live 13 Dec 2026: the model said "Kakaku memang kayu" for the tree-root trick.
  // The wood is the root he is biting, never Kancil's leg, so say it that way.
  out = out.replace(/\b(?:kakaku|kakiku memang kayu)\b/gi, (m) => (/memang/.test(m) ? 'yang kamu gigit memang kayu' : 'yang kamu gigit'));
  return out === sentence ? out : capFirst(out);
}

/**
 * Saying the caller's name in every sentence sounds like a recording. Keeps the first one in a turn and drops the rest.
 * @param {string} sentence
 * @param {{seen:boolean}} state one object per spoken turn
 */
export function dropRepeatedAddress(sentence, state) {
  let out = state.lang === 'en' ? normalizeEnglishAddress(sentence) : String(sentence);
  if (state.seen) {
    out = out
      .replace(/^(?:Pak Buaya|Mister Crocodile)[,!]\s+/, '')                 // "Pak Buaya, lihat batu itu!" -> "Lihat batu itu!"
      .replace(/,\s*(?:Pak Buaya|Mister Crocodile)(?=[,.!?])/g, '');          // "Kasihan kamu, Pak Buaya." -> "Kasihan kamu."
    if (/(?:Pak Buaya|Mister Crocodile)/.test(out) && out.replace(/(?:Pak Buaya|Mister Crocodile)/g, '').replace(/[^A-Za-z]/g, '')) out = out.replace(/(?:Pak Buaya|Mister Crocodile)/g, state.lang === 'id' ? 'kamu' : 'you'); // "Poor Mister Crocodile." -> "Poor you."
    if (out !== sentence) out = capFirst(out);
    if (!/[A-Za-z]/.test(out)) out = String(sentence);  // never leave an empty sentence
  }
  if (/(?:Pak Buaya|Mister Crocodile)/.test(out)) state.seen = true;
  return out;
}
