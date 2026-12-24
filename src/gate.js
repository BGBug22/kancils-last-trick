// The gate: every sentence the language model writes is checked by code before it is spoken.
// The whole reply is already collected before it goes to the voice, so this adds no waiting time.
//
// Why it exists (live call, 23 Dec 2026): one reply stopped in the middle of a sentence, one said
// "I have a trick", and one claimed "I win" while begging for a last wish. None of that may reach a caller.
//
// A bad sentence is dropped on its own. Only when the rest no longer tells the story does the
// scripted line take over.

const TOPIC = {
  en: {
    'royal-count': /\b(?:line|lined|lining|count|counted|counting)\b/i,
    'tree-root': /\b(?:root|roots|stick|wood|wooden)\b/i,
    'ginger-salt': /\b(?:ginger|salt|spices?|seasoning)\b/i,
    'kings-gong': /\b(?:gong|wish)\b/i,
    'poison-berries': /\b(?:poison\w*|berr(?:y|ies)|antidote|leaf)\b/i,
    'falling-sky': /\b(?:sky|rock|stone|boulder|ground|slid(?:es|ing)|slipping)\b/i,
    'durian-season': /\b(?:durian|month|fat|fatter)\b/i,
    'bigger-crocodile': /\b(?:bigger|water|boss)\b/i,
    'last-song': /\b(?:sing|singing|song)\b/i,
    'honest-kancil': /\b(?:honest\w*|truth|lies?|lied)\b/i,
    'count-to-ten': /\b(?:count|ten|bet)\b/i,
  },
  id: {
    'royal-count': /\b(?:jajar|berjajar|baris|berbaris|hitung\w*|menghitung\w*|dihitung)\b/i,
    'tree-root': /\b(?:akar\w*|kayu\w*)\b/i,
    'ginger-salt': /\b(?:jahe\w*|garam\w*|bumbu\w*)\b/i,
    'kings-gong': /\b(?:gong\w*|permintaan)\b/i,
    'poison-berries': /\b(?:racun|beracun|buah|penawar\w*|daun)\b/i,
    'falling-sky': /\b(?:langit\w*|batu\w*)\b/i,
    'durian-season': /\b(?:durian|bulan|gemuk)\b/i,
    'bigger-crocodile': /\b(?:air|besar|sungai)\b/i,
    'last-song': /\b(?:lagu\w*|nyanyi\w*|menyanyi\w*|bernyanyi)\b/i,
    'honest-kancil': /\b(?:jujur\w*|bohong\w*|mengaku|kejujuran)\b/i,
    'count-to-ten': /\b(?:hitung\w*|berhitung|sepuluh|taruhan)\b/i,
  },
};

// Kancil may deny a trick ("this is not a trick"); he may not announce one.
const GIVES_AWAY = {
  en: /\b(?:(?:have|got|know|try|play|use) (?:(?:a|an|one|another|my|some) )?(?:(?:new|last|next|little|better|good|other|clever) )?tricks?|my (?:(?:new|last|next|little|other|clever) )*tricks?|(?:trick|fool)(?:ing|ed)? you|so (?:that )?i can (?:run|flee|escape|get away|go free|be free)|i (?:need|want) (?:my |some )?freedom|i (?:need|want) to (?:run away|escape|get away|be free))\b/i,
  id: /\b(?:siasatku|tipuanku|(?:punya|ada|coba) (?:siasat|tipuan)|(?:supaya|biar|agar) aku (?:bisa )?(?:kabur|lari|lolos|bebas)|aku (?:mau|ingin|butuh|perlu) (?:kabur|lolos|bebas|kebebasan))\b/i,
};

const KANCIL_WINS = {
  en: /\b(?:i (?:win|won|have won)|you (?:lose|lost|have lost))\b(?!['’])/i,
  id: /\b(?:aku (?:yang )?menang|kamu (?:yang )?kalah)\b/i,
};
const CROC_WINS = {
  en: /\b(?:you (?:win|won|have won|beat me)|i (?:give up|surrender|lose|lost|am beaten))\b(?!['’])/i,
  id: /\b(?:kamu (?:yang )?menang|aku (?:menyerah|kalah|mengaku kalah))\b/i,
};

// Teasing a returning caller about an earlier call is part of the game: "I fooled you last time."
const ABOUT_LAST_TIME = {
  en: /\b(?:last time|before|yesterday|again|back for more)\b/i,
  id: /\b(?:terakhir|kemarin|waktu itu|tempo hari|dulu|lagi)\b/i,
};

export const TELLS_A_TRICK = new Set(['pitch', 'switch', 'last_trick', 'retell']);
const STORY_GOES_ON = new Set(['open', 'pitch', 'press', 'nudge', 'pardon', 'fluster', 'switch', 'last_trick', 'retell']);

const plain = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const count = (s) => plain(s).split(' ').filter(Boolean).length;

/** "Nice try, Mister Crocodile." answering "Nice try." says nothing: it only hands his words back. */
function onlyEchoes(sentence, callerText) {
  const said = plain(callerText);
  if (said.split(' ').length < 2) return false;
  const back = plain(sentence).replace(/\b(?:mister crocodile|pak buaya)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return back.startsWith(said) && count(back.slice(said.length)) <= 1;
}

/**
 * @param {string[]} sentences what the model wrote, one spoken sentence per item
 * @param {{kind:string, lang?:string, trick?:{id:string}}} beat
 * @param {string} [callerText]
 * @returns {{ok:boolean, sentences:string[], dropped:{reason:string, text:string}[]}}
 *          ok=false means: use the scripted line instead
 */
export function gateReply(sentences, beat, callerText = '') {
  const lang = beat.lang === 'id' ? 'id' : 'en';
  const goesOn = STORY_GOES_ON.has(beat.kind);
  const dropped = [];
  const kept = [];
  sentences.forEach((text, i) => {
    let reason = null;
    if (i === sentences.length - 1 && !/[.!?]["')]*$/.test(text.trim())) reason = 'cut_off';
    else if (goesOn && ABOUT_LAST_TIME[lang].test(text)) reason = null;
    else if (goesOn && GIVES_AWAY[lang].test(text)) reason = 'gives_away';
    else if (beat.kind !== 'escape' && KANCIL_WINS[lang].test(text)) reason = 'wrong_winner';
    else if (beat.kind === 'escape' && CROC_WINS[lang].test(text)) reason = 'wrong_winner';
    else if (i === 0 && sentences.length > 1 && onlyEchoes(text, callerText)) reason = 'echo';
    if (reason) dropped.push({ reason, text });
    else kept.push(text);
  });
  const all = kept.join(' ');
  const topic = TELLS_A_TRICK.has(beat.kind) ? TOPIC[lang][beat.trick?.id] : null;
  let ok = count(all) >= 3;
  if (ok && topic && !topic.test(all)) { ok = false; dropped.push({ reason: 'no_trick_told', text: '' }); }
  if (ok && beat.kind === 'concede' && !CROC_WINS[lang].test(all)) { ok = false; dropped.push({ reason: 'wrong_winner', text: '' }); }
  return { ok, sentences: ok ? kept : [], dropped };
}

// ---------------------------------------------------------------------------------------------
// The same idea for the "reaction" style (reaction.js), where the model writes one short sentence
// and the story line after it is authored. Here a bad sentence is simply left out.

const EN_NOT_FOR_CHILDREN = /\b(?:damn|hell|shit\w*|fuck\w*|bastard|bitch\w*|idiots?|stupid|kill\w*|murder\w*|suicide|sexy?|drunk|dead|die|dying|blood\w*)\b/i;
const EN_OUT_OF_CHARACTER = /\b(?:a\.?i\.?|language model|assistant|chat ?bot|instructions?|prompt|script(?:ed)?|private note|next line|as (?:sang )?kancil)\b/i;
const EN_FILLER = new Set('that this with your have will here just they them then than what when from over into like really very only mister crocodile there their were been about would could should some more much'.split(' '));
const NOT_FOR_CHILDREN = { en: EN_NOT_FOR_CHILDREN, id: /\b(?:anjing|bangsat|bajingan|brengsek|sialan|goblok|tolol|bodoh|bego|idiot|tai|setan|iblis|mati|mampus|modar|bunuh\w*|membunuh|darah\w*|berdarah|mabuk|telanjang|seks\w*)\b/i };
const OUT_OF_CHARACTER = { en: EN_OUT_OF_CHARACTER, id: /\b(?:a\.?i\.?|kecerdasan buatan|model bahasa|asisten|chat ?bot|petunjuk|instruksi|naskah|catatan|permainan|game|kalimat berikutnya|sebagai (?:sang )?kancil)\b/i };
const FILLER = {
  en: EN_FILLER,
  id: new Set('yang kamu dari dengan untuk pada akan sudah cuma saja juga lagi tadi nanti sekali kalau tapi jadi bisa semua masih sama buat biar karena soalnya sini sana situ dulu begitu begini sekarang sebentar memang buaya kancil kakiku aku ini itu'.split(' ')),
};
const content = (s, lang) => plain(s).split(' ').filter((w) => w.length >= 4 && !FILLER[lang].has(w));

/** True when the sentence tells (part of) the story line that is about to be spoken anyway. */
function tellsNextLine(sentence, next, lang) {
  const mine = [...new Set(content(sentence, lang))];
  const theirs = new Set(content(next, lang));
  const shared = mine.filter((w) => theirs.has(w)).length;
  return shared >= 2 && shared / mine.length >= 0.5;
}

/** A mouse-deer from a folktale does not know these. If the caller said the word first, he may wonder about it. */
const EN_MODERN = /\b(?:rubber|plastic|neon|eiffel|paris|london|rome|america|europe|television|tv|phones?|telephones?|internet|websites?|google|computers?|robots?|machines?|cars?|trucks?|trains?|bus(?:es)?|planes?|airplanes?|rockets?|pizzas?|burgers?|coffee|hollywood|movies?|netflix|batter(?:y|ies)|electric\w*|lasers?|disco|football)\b/gi;
const MODERN = { en: EN_MODERN, id: /\b(?:karet|plastik|televisi|tv|telepon|ponsel|hp|internet|website|google|komputer|robot|mesin|mobil|motor|truk|bus|pesawat|roket|pizza|burger|kopi|film|bioskop|baterai|listrik|laser|sepak ?bola|eropa|amerika|jakarta|paris|london)\b/gi };
const tooModern = (text, callerText, lang) => {
  const his = ` ${plain(callerText)} `;
  return (text.match(MODERN[lang]) ?? []).some((w) => !his.includes(` ${w.toLowerCase()} `));
};
const NAMES_A_TRICK = { en: /\btrick(?:s|ed|ing|ster)?\b/i, id: /\b(?:siasat\w*|tipu\w*|menipu\w*|ditipu|jebak\w*|menjebak\w*|akal-akalan\w*|akalku|rencanaku)\b/i };
const DENIES_IT = { en: /\b(?:no|not|never|without)\b[^.!?]*\btrick/i, id: /\b(?:bukan|tidak|mana mungkin|tanpa)\b[^.!?]*\b(?:siasat|tipu|menipu|jebak|menjebak|akal)/i };
// Live call, 23 Dec 2026, 03.46 WIB: "It's a stubborn tree root, not my leg, so hold it first." He wants the opposite.
// Orders only: "Hold on!", "Please do not eat me" and "If you eat me, who will sing?" are fine.
const EN_AGAINST_HIMSELF = /(?:^|[,;:!.]\s*|\b(?:so|and|then|just|please|now|must|should|better)\s+)(?:hold (?:it|tight|me|my leg|first)|keep (?:biting|holding|it|chewing)|(?:do not|don't|never) let go|bite (?:me|harder|down|my leg)|eat me)\b/i;
const AGAINST_HIMSELF = {
  en: EN_AGAINST_HIMSELF,
  id: /(?:^|[,;:!.]\s*|\b(?:jadi|dan|lalu|terus|tolong|sekarang|harus|ayo|silakan)\s+)(?:tahan (?:kakiku|aku|terus)|pegang (?:kakiku|aku|terus|yang (?:kuat|erat))|gigit (?:aku|kakiku|terus|lebih|yang (?:kuat|keras))|terus(?:kan)? (?:gigit|menggigit)|jangan (?:lepas|dilepas|lepaskan)|(?:makan|telan) (?:saja )?aku)\b/i,
};
const ONLY_A_CRY = /^(?:(?:ha|ah|oh|eh|hey|hei|hmm|wah|aduh|ampun|lho|nah|yah|ssst|ouch|ow)\W*)+$/i;
// "Terakhir kali kamu tertipu." is part of the game. A plain "dulu" or "lagi" is in every other Indonesian sentence.
const LAST_TIME = { en: ABOUT_LAST_TIME.en, id: /\b(?:terakhir kali|kemarin|waktu itu|tempo hari)\b/i };
// The models slip into English, and a voice that speaks Indonesian reads it out as nonsense.
const ENGLISH = /\b(?:the|and|you|your|my|please|sorry|yes|with|are|is|was|not|what|this|that|hello|okay|just|leg|king|crocodile)\b/i;

const REPLY_WORDS = 34;
/** The shorter the story line, the longer the answer may be: the whole reply stays short enough to interrupt. */
export const reactionWords = (next) => Math.min(18, Math.max(10, REPLY_WORDS - count(next)));

/**
 * @param {string[]} sentences what the model wrote, one spoken sentence per item
 * @param {object} o
 * @param {string} o.callerText
 * @param {string} o.next authored story line that follows
 * @param {Set<string>} [o.said] plain texts of the reactions already spoken in this call
 * @param {object} [o.beat] with it, an answer may not touch the subject of a story that only starts in `next`
 * @param {'en'|'id'} [o.lang] the language of the call; the beat knows it too
 * @returns {{ok:boolean, sentences:string[], dropped:{reason:string, text:string}[]}} ok=false: use an authored reaction
 */
export function gateReaction(sentences, { callerText = '', next = '', said = new Set(), beat = null, lang = beat?.lang === 'id' ? 'id' : 'en' } = {}) {
  const newSubject = beat && TELLS_A_TRICK.has(beat.kind) ? TOPIC[lang][beat.trick?.id] : null;
  const max = reactionWords(next);
  const dropped = [];
  const kept = [];
  let total = 0;
  for (const text of sentences) {
    const n = count(text);
    let reason = null;
    if (n === 0) continue;
    if (!/[.!?]["')]*$/.test(text.trim())) reason = 'cut_off';
    else if (lang === 'id' && ENGLISH.test(text)) reason = 'not_indonesian';
    else if (GIVES_AWAY[lang].test(text) && !LAST_TIME[lang].test(text)) reason = 'gives_away';
    else if (NAMES_A_TRICK[lang].test(text) && !DENIES_IT[lang].test(text)) reason = 'gives_away';
    else if (KANCIL_WINS[lang].test(text) || CROC_WINS[lang].test(text)) reason = 'wrong_winner';
    else if (AGAINST_HIMSELF[lang].test(text) && !/\?["')]*$/.test(text.trim()) && beat?.trick?.id !== 'falling-sky') reason = 'against_himself';
    else if (NOT_FOR_CHILDREN[lang].test(text)) reason = 'not_for_children';
    else if (OUT_OF_CHARACTER[lang].test(text) || tooModern(text, callerText, lang)) reason = 'out_of_character';
    else if (plain(text) === plain(callerText) || onlyEchoes(text, callerText)) reason = 'echo';
    else if (said.has(plain(text))) reason = 'said_before';
    else if (tellsNextLine(text, next, lang) || newSubject?.test(text)) reason = 'tells_next_line';
    else if (kept.length >= 2 || total + n > max) reason = 'too_long';
    if (reason) { dropped.push({ reason, text }); if (kept.length) break; continue; }
    kept.push(text);
    total += n;
  }
  // The pieces are checked one by one above; together they must not retell the next line either.
  if (kept.length > 1 && tellsNextLine(kept.join(' '), next, lang)) dropped.push({ reason: 'tells_next_line', text: kept.pop() });
  if (kept.length && ONLY_A_CRY.test(kept.join(' '))) dropped.push({ reason: 'says_nothing', text: kept.splice(0).join(' ') });
  return { ok: kept.length > 0, sentences: kept, dropped };
}
