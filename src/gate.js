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
    'falling-sky': /\b(?:sky|rock)\b/i,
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

const TELLS_A_TRICK = new Set(['pitch', 'switch', 'last_trick']);
const STORY_GOES_ON = new Set(['open', 'pitch', 'press', 'nudge', 'fluster', 'switch', 'last_trick']);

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
