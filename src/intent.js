// Deterministic caller-intent classifier, English and Indonesian.
// No LLM and no I/O: the game outcome never depends on what a model "feels" the caller meant.
//
// Returns 'fall' (the caller goes along with Kancil), 'resist' (the caller refuses) or 'neutral'.
// 'fall' ends the story and 'resist' burns a trick, so anything unclear must come out 'neutral'.
//
// How it works, in order:
//   1. normalise: lower-case, strip accents, expand contractions, fold slang spellings ("gak", "ngga" -> "tidak")
//   2. split into clauses on punctuation and on "tapi" / "but"
//   3. find cues in each clause: release / believe / trick phrases (strong fall), bare agreement (weak fall),
//      refusals, accusations, threats, "be quiet" (resist)
//   4. flip a fall cue that sits under a negation ("jangan harap kulepas", "I'm not letting you go")
//   5. drop cues inside questions, conditionals and doubt ("Kenapa harus kulepas?", "Kalau kamu bohong, ...")
//   6. combine in spoken order; conflicting cues without a clear turn ("tapi yaudah", "but fine") stay neutral

const ALIAS = {
  // Indonesian negators, everyday spellings and likely speech-to-text variants
  nggak: 'tidak', ngga: 'tidak', enggak: 'tidak', engga: 'tidak', gak: 'tidak', ga: 'tidak', gk: 'tidak', kagak: 'tidak',
  ndak: 'tidak', nda: 'tidak', tak: 'tidak', tdk: 'tidak', ngak: 'tidak', gag: 'tidak', tida: 'tidak',
  // agreement spellings
  ok: 'oke', okay: 'oke', okey: 'oke', okai: 'oke', oki: 'oke', okeh: 'oke', iyah: 'iya', iye: 'iya', iyaa: 'iya', yoi: 'iya',
  yaudah: 'ya sudah', yauda: 'ya sudah', yowes: 'ya sudah', yowis: 'ya sudah', yasudah: 'ya sudah', yawes: 'ya sudah',
  yup: 'yep', yea: 'yeah', yah: 'ya', alright: 'all right', silahkan: 'silakan',
  // pronouns and common short forms
  ku: 'aku', gue: 'aku', gua: 'aku', gw: 'aku', saya: 'aku', lu: 'kamu', lo: 'kamu', elo: 'kamu', kau: 'kamu', engkau: 'kamu',
  udah: 'sudah', dah: 'sudah', aja: 'saja', gitu: 'begitu', gini: 'begini', bener: 'benar', boong: 'bohong', bo: 'bo',
  tau: 'tahu', denger: 'dengar', diem: 'diam', bgt: 'banget', nengok: 'menengok', noleh: 'menoleh', emang: 'memang', emangnya: 'memangnya', kalo: 'kalau', klo: 'kalau', tp: 'tapi', tetapi: 'tapi',
  gimana: 'bagaimana', bakalan: 'bakal', pengen: 'ingin', pingin: 'ingin', abis: 'habis', ama: 'sama',
  // English contractions (with or without the apostrophe)
  "don't": 'do not', dont: 'do not', "doesn't": 'does not', doesnt: 'does not', "didn't": 'did not', didnt: 'did not',
  "won't": 'will not', wont: 'will not', "wouldn't": 'would not', wouldnt: 'would not', "can't": 'can not', cant: 'can not',
  cannot: 'can not', "couldn't": 'could not', couldnt: 'could not', "shouldn't": 'should not', shouldnt: 'should not',
  "isn't": 'is not', isnt: 'is not', "aren't": 'are not', arent: 'are not', "ain't": 'is not', aint: 'is not',
  "wasn't": 'was not', wasnt: 'was not', "i'm": 'i am', im: 'i am', "i'll": 'i will', "i'd": 'i would', "i've": 'i have',
  "you're": 'you are', youre: 'you are', "you'll": 'you will', "that's": 'that is', thats: 'that is', "there's": 'there is',
  theres: 'there is', "it's": 'it is', "let's": 'let us', gonna: 'going to', wanna: 'want to', gotta: 'got to', kinda: 'kind of',
  dunno: 'do not know', nuh: 'no', nay: 'no',
};

const NUMS = 'one|two|three|four|five|six|seven|eight|nine|ten|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh';
const NUM_COMMA = new RegExp(`\\b(${NUMS})\\s*[,.!]+\\s*(?=(?:${NUMS})\\b)`, 'g');

const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'")
  .replace(/([a-z])\1{2,}/g, '$1')            // "nggaaak" -> "nggak", "okeee" -> "oke", "nooo" -> "no"
  .replace(/\byeah,? right\b/g, 'yeahright') // sarcasm that a comma would otherwise split
  .replace(/\bkalau (begitu|gitu)\b/g, 'maka') // "in that case", not a condition
  .replace(NUM_COMMA, '$1 ')                   // "one, two, three" and "One. Two. Three." are one phrase, not three clauses
  .replace(/-/g, ' ')
  .replace(/\bke ?mana[ -]?mana\b/g, 'ke mana saja');

function words(raw) {
  const out = [];
  for (let w of raw.match(/[a-z0-9']+/g) ?? []) {
    w = w.replace(/^'+|'+$/g, '');
    if (!w) continue;
    out.push(...(ALIAS[w] ?? w).split(' '));
  }
  return out;
}

const set = (s) => new Set(s.split(/\s+/).filter(Boolean));
const TURN = set('tapi namun but though however eh maksudku');
const FILLER = set(`hm hmm eh em uh um oh ah anu wah aduh lah deh dong sih kok kan nih tuh kancil cil pak bro please sorry maaf well so
  terima kasih thanks thank you sir kamu`);
const NEG = set('tidak jangan bukan belum tanpa hampir nyaris ogah emoh enggan mustahil not never no almost nearly without');
const AUX = set(`akan bakal mau pernah bisa sudi perlu usah harap ingin lagi ada jadi juga masih tetap sampai mudah gampang
  will would do did does am is are was be been going to ever even just really still want about can could have that so easily dare`);
const PRON = set('aku kamu i you we kita dia he');
const QWORD_LEAD = set('kenapa mengapa ngapain apakah haruskah harus masa apa siapa mana kapan bagaimana berapa should why must what shall who where when which how');
const DOUBT_LEAD = set('beneran benaran benarkah masa yakin serius really seriously sungguh');
const COND = set('kalau jika bila seandainya andai if unless');
const ASK = set(`terus lalu lanjut lanjutkan apa siapa mana kapan kenapa bagaimana berapa what who where when why how which then and`);
const WH = set('apa apaan siapa kapan berapa kenapa mengapa bagaimana mana what how why who which where');

const OBJ = set('it that this itu ini begitu dengar listen lagi anymore again ya menuruti menurut nurut turuti happen');
const GENERIC_REFUSAL = /^(?:tidak (?:mau|akan|bakal|usah|perlu|boleh)|will not|would not|not going to)$/;

const rx = (src) => new RegExp(`(?<= )(?:${src})(?= )`, 'g');
const NOW = rx('sekarang|langsung|hari ini|saat ini|detik ini|malam ini|now|immediately|today|tonight|this instant');

// Phrases that only look like a refusal or an agreement.
const NEUTRAL_IDIOM = rx([
  'tidak (?:tahu|mengerti|ngerti|paham|yakin|jelas|dengar|kedengaran|nangkap|mudeng)', 'belum (?:tahu|yakin|paham|jelas)',
  '(?:do|did|does|can|could) not (?:know|hear|understand|get|catch|follow)', 'not (?:so )?sure', 'no idea', 'oh no', 'no wonder',
  'never mind', 'go on(?! then)', 'tell me more', 'ceritakan lagi', 'boleh (?:aku )?(?:tanya|nanya|tahu)', '(?:are )?you sure',
  'can i ask', 'i am sure', 'for sure',
].join('|'));
const OK_IDIOM = rx([
  'tidak apa apa', 'tidak apa', 'tidak papa', 'tidak masalah', 'tidak keberatan', 'kenapa tidak', 'siapa takut',
  'no problem', 'no worries', 'why not', 'do not mind',
].join('|'));
const HEDGE = rx([
  'mungkin', 'kayaknya', 'sepertinya', 'kelihatannya', 'entah', 'entahlah', 'ragu', 'bingung', 'bagaimana ya', 'pikir pikir',
  'pikir dulu', 'kupikir dulu', 'lihat nanti', 'tidak yakin', 'belum yakin',
  'maybe', 'perhaps', 'i guess', 'i suppose', 'not (?:so )?sure', 'kind of', 'we will see', 'let me think',
  'do not know', '(?:do|can) not see', 'tidak (?:lihat|melihat|kelihatan)', 'tidak ada (?:siapa|apa)',
].join('|'));
const DEFER = rx('nanti|besok|lusa|bulan depan|minggu depan|habis itu|setelah itu|later|tomorrow|next (?:month|week|time)|afterwards|after that');

const RHETORICAL = rx([
  'kamu (?:pikir|kira|sangka)', 'dikira', 'memang(?:nya)? aku', 'siapa (?:yang|juga)(?: mau| percaya| bilang)?', 'ngapain aku',
  'mana (?:bisa|mau|sudi)', '(?:do )?you (?:really )?think i', 'do you take me', 'why would i',
  'who would', 'like i would', 'as if i',
].join('|'));
const THREAT = rx([
  'ku(?:makan|santap|telan|lahap|kunyah|gigit|caplok|terkam)[a-z]*',
  'aku (?:(?:akan|mau|bakal|tetap|langsung|ingin) )*(?:makan|santap|telan|gigit|kunyah|lahap|caplok|terkam)(?: kamu)?',
  '(?:makan|santap|telan|gigit|kunyah|caplok|terkam) (?:saja )?kamu', '(?:me)?makanmu', 'menelanmu', 'menggigitmu', 'menyantapmu',
  'makan (?:malam|siang)ku', 'santapanku', 'jadi santapan',
  '(?:eat|eating|bite|biting|swallow|swallowing|chew|chewing|devour|gobble) you', 'i will eat', 'time to eat',
  '(?:while|when) i (?:chew|eat|bite|swallow)', 'i am (?:chewing|eating|biting|swallowing)', 'bite (?:both|down)',
  'you are (?:still )?(?:my )?(?:dinner|lunch|supper|breakfast|snack|food|meal)', 'dinner ?time',
  '(?:dinner|lunch) (?:is )?(?:starting|today|now)', 'my stomach', 'masuk perutku', 'makananku', 'perutku saja',
].join('|'));
const VICTIM = rx([
  'tertipu', 'ketipu', 'ditipu', 'kena tipu', 'dibohongi', 'dikibuli', 'dikadali', 'terkecoh', 'termakan',
  'fooled', 'tricked', 'fall(?:ing)? for', 'fool(?:ing)? me', 'trick(?:ing)? me', 'lie(?:d)? to me', 'lying to me',
].join('|'));
const ACCUSE = rx([
  'bohong[a-z]*', 'pembohong', 'bo ong', 'dusta', 'tipu(?:an|anmu|muslihat)?', 'menipu(?:ku)?', 'nipu', 'penipu', 'ngibul', 'kibul',
  'akal(?:mu| akalan[a-z]*| bulus[a-z]*)', 'modus', 'ngarang', 'mengarang', 'mengada ada', 'ngada ngada', 'ngaco', 'ngawur',
  'omong kosong', 'bualan', 'membual', 'alasan saja', 'banyak alasan', 'mana mungkin', 'mana ada', 'halah', 'alah', 'enak saja',
  'basi', 'licik', 'pura pura', 'muslihat', 'jebakan', 'mimpi',
  'liar', 'lie', 'lies', 'lying', 'lied', 'tricks?', 'trickery', 'nice try', 'nonsense', 'rubbish', 'baloney', 'fake', 'yeahright',
  'as if', 'born yesterday', 'scam', 'bluff(?:ing)?', 'in your dreams', 'dream on', 'good try',
].join('|'));
const REFUSE = rx([
  'ogah', 'emoh', 'tidak (?:mau|sudi|akan|bakal|usah|perlu|boleh|bisa begitu)', 'menolak', 'kutolak', 'jangan (?:harap|mimpi)',
  'tidak jadi', 'stays? (?:shut|closed)', 'staying (?:shut|closed)', 'tetap (?:rapat|tertutup|kututup|kugigit|kupegang)',
  'not opening', 'there is no', 'do not care', 'tidak peduli', 'bodo amat', 'masa bodoh',
  'not going anywhere', 'going nowhere', 'tidak (?:akan |bakal |boleh )?ke mana saja', 'tetap di (?:mulutku|sini|situ)',
  'will not', 'would not', 'refuse', 'no way', 'no chance', 'not a chance', 'not happening', 'not going to', 'forget it',
  'fetch it yourself', 'do it yourself', 'ambil sendiri', 'cari sendiri', 'i am not moving', 'aku tidak bergerak', 'tidak bergerak', 'stay shut', 'stays shut', 'remain shut',
  'never', 'nope', 'no thanks', 'no more', 'not today',
].join('|'));
const HUSH = rx([
  'diam', 'tutup mulut[a-z]*', 'berisik', 'cerewet', 'bawel', 'banyak (?:omong|bicara|cakap)', 'sudah cukup', 'cukup sudah', 'hentikan',
  'stop', 'shut up', 'enough', 'be quiet', 'quiet', 'save it', 'spare me', 'zip it',
].join('|'));
const RELEASE = rx([
  '(?:ku|kau)?(?:me|nge|di)?lepas(?:kan|in)?(?:lah)?(?:mu|nya)?', '(?:ku|mem|di)?bebas(?:kan|in)?(?:mu)?', 'pergilah', 'larilah',
  'pergi (?:sana|kamu|saja|deh|gih|lah|sekarang)', '(?:sana|boleh|silakan|cepat) (?:pergi|lari)',
  'let(?:ting)? (?:you )?go', 'release(?: you)?', 'set(?:ting)? you free', 'you are free', 'free to go', 'you (?:can|may) go',
  'off you go', 'go away', 'get away from me', 'go ahead', 'go free', 'run along', 'get out of here', 'go on then', '(?:now|just|then|so) go', 'go (?:then|now)',
].join('|'));
const BELIEVE = rx([
  'percaya', 'masuk akal', 'benar juga', 'ada benarnya', 'ide bagus', 'kamu benar', 'boleh juga',
  'believe(?: you)?', 'trust(?: you)?', 'buy (?:it|that)', 'makes? sense', 'good idea', 'good point', 'fair enough', 'you are right',
].join('|'));
const AGREE = rx([
  'iya', 'oke', 'baik', 'baiklah', 'okelah', 'bolehlah', 'boleh', 'silakan', 'setuju', 'sip', 'siap', 'ayo', 'monggo', 'ya sudah',
  'betul', 'yes', 'yeah', 'yep', 'sure', 'fine', 'all right', 'deal', 'agreed',
].join('|'));

// Words of a joking threat: "Wait here while I sharpen my teeth", "I will get the salt from your tears".
// Next to a single trick phrase, and without any word of agreement, they mean he is playing, not obeying.
// "I will eat you" is not in here on purpose: "I count to ten and then I eat you" does accept the bet.
const MENACE = rx([
  'teeth', 'tooth', 'fangs?', 'claws?', 'bones?', 'ribs?', 'skull', 'necks?', 'throats?', 'bell(?:y|ies)', 'stomachs?', 'tummy', 'guts?', 'tears?', 'blood',
  'dessert', 'funeral', 'grave', 'goodbyes?', 'last words', 'finish(?:ed)? (?:with )?you', 'done with you', 'sharpen(?:ing)?', 'crunch[a-z]*', 'crush[a-z]*',
  'gigi(?:ku|mu)?', 'taring[a-z]*', 'tulang[a-z]*', 'rusuk[a-z]*', 'leher[a-z]*', 'perut(?:ku|mu)?', 'dalam perut', 'darah[a-z]*', 'air mata[a-z]*', 'luka[a-z]*',
  'kuburan[a-z]*', 'tamat', 'riwayatmu', 'selamat tinggal', 'habisi', 'mengasah', 'kuasah', 'asah',
].join('|'));

// Choice B: short/ambiguous trick phrases (a noun, a time, a count fragment, a
// perception request, a wh-phrase, any single word) only count as compliance
// with a clear sign of going along elsewhere in the utterance. A phrase that
// describes the caller's own action ("hold the rock", "pukul gong") is strong.
const WEAK_PHRASE = new Set(`hold it|i wish for|honesty deserves|my river|next month|one two|real leg|other leg|real one|other one|last wish|one song|farewell song|my wish|show me|show him|hurry back|be quick|get some|for being honest|bulan depan|satu dua|yang asli|kaki asli|kaki satunya|yang satunya|permintaan terakhir|satu lagu|lagu perpisahan|cepat kembali|cepat balik|jangan lama|lebih gemuk|gemuk dulu|habis durian|kamu jujur|coba lihat`.split('|'));
const GRANT_VERB = set('sing fetch hurry nyanyi bernyanyi menyanyi ambil');
const COMMIT = rx('i will|let me|i am going to|i am turning|i am letting|aku akan|biar aku|biar ku[a-z]*|akan ku|silakan|go ahead|aku (?:lihat|menoleh|nengok|menengok|tutup|pukul|lawan|hajar|ambil|panggil|tahan|pegang|hitung|buka)');
const COUNT_WORD = new Set(NUMS.split('|'));
const IMPERATIVE_STRONG = set('tengok menengok menoleh baris berjajar berbaris carilah nyanyilah');
function isWeakPhrase(text, toks, h) {
  if (h.len === 1) return !/^ku/.test(text) && !IMPERATIVE_STRONG.has(text);
  const parts = text.split(' ');
  // "one two" mentioned is weak; actually counting on ("one two three") is the act itself
  if (parts.every((w) => COUNT_WORD.has(w))) return !COUNT_WORD.has(toks[h.at + h.len]);
  if (WEAK_PHRASE.has(text)) return true;
  if (/^(?:show me|show him|tunjukkan)\b/.test(text)) return true;
  if (parts.some((w) => WH.has(w))) return true;
  return false;
}

/** Token index and length of every match of `re` in a clause string that starts and ends with a space. */
function hits(s, re) {
  const out = [];
  re.lastIndex = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const at = s.slice(0, m.index).split(' ').length - 2;
    out.push({ at, len: m[0].split(' ').length });
    if (m[0] === '') re.lastIndex += 1;
  }
  return out;
}

/**
 * Is the cue starting at token `at` under a negation? Walks left over auxiliaries and pronouns only.
 * Returns the index of the negator, or -1.
 */
function negatorOf(toks, at, idiom = []) {
  let sawAux = false;
  let sawPron = false;
  for (let j = at - 1; j >= 0 && j >= at - 6; j -= 1) {
    const w = toks[j];
    if (NEG.has(w)) {
      if (idiom[j]) return -1;                                 // the "no" of "oh no" negates nothing
      if (w === 'no' && j !== at - 1) return -1;               // "no" only negates the noun right after it
      if (j === 0 && sawPron && (w === 'tidak' || w === 'bukan') && !sawAuxBefore(toks, j, at)) return -1; // "tidak, aku lepas" is not "tidak akan kulepas"
      return j;
    }
    if (PRON.has(w)) { sawPron = true; continue; }
    if (AUX.has(w)) { sawAux = true; continue; }
    return -1;
  }
  void sawAux;
  return -1;
}
// true when an auxiliary sits between the negator and the first pronoun after it ("nggak bakal aku lepasin")
function sawAuxBefore(toks, neg, at) {
  for (let j = neg + 1; j < at; j += 1) {
    if (PRON.has(toks[j])) return false;
    if (AUX.has(toks[j])) return true;
  }
  return false;
}

function clausesOf(text) {
  const out = [];
  for (const m of fold(text).matchAll(/([^.!?;,:\n]+)([.!?;,:\n]*)/g)) {
    const toks = words(m[1]);
    const question = m[2].includes('?');
    let cur = [];
    let turn = false;
    const push = () => { if (cur.length) out.push({ toks: cur, question, turn }); };
    for (const w of toks) {
      if (TURN.has(w)) { push(); cur = []; turn = true; } else cur.push(w);
    }
    push();
    if (!cur.length && turn && out.length) out.at(-1).turnAfter = true;
  }
  return out;
}

/**
 * Live call, 24 Dec 2026, 12.46 WIB: a short, sharp "Tidak!" (no) came back from speech-to-text as "Tiga." (three). Nobody
 * answers a story with a bare number, unless the story is about counting.
 */
const COUNTING = new Set(['count-to-ten', 'royal-count']);
const heardRight = (text, trick, lang) => (lang === 'id' && /^\W*tiga\W*$/i.test(text) && !COUNTING.has(trick?.id) ? 'tidak' : text);

/**
 * Full analysis, exposed for tests and logs.
 * @returns {{intent:'fall'|'resist'|'neutral', events:Array<{k:'R'|'S'|'W', why:string}>, hedge:boolean}}
 */
export function analyzeIntent(text, trick, lang = 'en') {
  const clauses = clausesOf(heardRight(text, trick, lang));
  const phraseRe = (trick?.fallPhrases ?? []).length
    ? rx(trick.fallPhrases.map((p) => words(fold(p)).join(' ')).filter(Boolean).map((p) => `${p}(?:nya|mu|ku|lah)?`).join('|'))
    : null;
  const events = [];
  let hedge = false;
  let conditional = false;
  let deferred = false;
  let urgent = false;
  const threats = [];
  const commitClauses = new Set();
  const clauseToks = [];

  clauses.forEach((c, ci) => {
    const { toks } = c;
    const s = ` ${toks.join(' ')} `;
    const used = new Array(toks.length).fill(false);
    const free = (h) => { for (let i = h.at; i < h.at + h.len; i += 1) if (used[i]) return false; return true; };
    const take = (h) => { for (let i = h.at; i < h.at + h.len; i += 1) used[i] = true; };
    const add = (k, h, why, extra = {}) => events.push({ k, ci, at: h.at, why, turn: c.turn, ...extra });

    if (hits(s, HEDGE).length) hedge = true;
    if (hits(s, DEFER).length) deferred = true;
    if (hits(s, NOW).length) urgent = true;
    clauseToks[ci] = toks;
    if (!c.question && hits(s, COMMIT).length) commitClauses.add(ci);
    const hasCond = toks.some((w) => COND.has(w));
    if (hasCond) conditional = true;
    const lead = toks.find((w) => !FILLER.has(w));
    c.toksUsed = used;
    const doubting = DOUBT_LEAD.has(lead) || (lang === 'en' && lead === 'will' && c.question);
    const rhetorical = hits(s, RHETORICAL);

    for (const h of hits(s, NEUTRAL_IDIOM)) take(h);
    const idiom = used.slice();
    const local = [];
    const put = (k, h, why, extra = {}) => { take(h); local.push({ k, h, why, ...extra }); };

    for (const h of hits(s, OK_IDIOM)) if (free(h) && toks.slice(0, h.at).every((w) => FILLER.has(w))) put('W', h, 'ok-idiom', { phrase: true });
    if (phraseRe) for (const h of hits(s, phraseRe)) if (free(h)) put('S', h, 'trick-phrase', { phrase: true, weak: isWeakPhrase(toks.slice(h.at, h.at + h.len).join(' '), toks, h), hasWh: toks.slice(h.at, h.at + h.len).some((w) => WH.has(w)) });
    for (const h of hits(s, THREAT)) if (free(h)) put('T', h, 'threat');
    for (const h of rhetorical) if (free(h)) put('R', h, 'rhetorical');
    for (const h of hits(s, VICTIM)) if (free(h)) put('R', h, 'will-not-be-fooled');
    for (const h of hits(s, ACCUSE)) if (free(h)) put('A', h, 'accuse');
    for (const h of hits(s, RELEASE)) if (free(h)) put('S', h, 'release');
    for (const h of hits(s, BELIEVE)) if (free(h)) put('S', h, 'believe');
    for (const h of hits(s, REFUSE)) if (free(h)) put('R', h, 'refuse');
    for (const h of hits(s, HUSH)) if (free(h)) put('R', h, 'hush');
    for (const h of hits(s, AGREE)) if (free(h)) put('W', h, 'agree');

    const content = toks.filter((w) => !FILLER.has(w));
    // "ya" and "go" only count where they cannot be a particle or part of another phrase
    if (ci === 0 && toks[0] === 'ya' && !used[0]) put('W', { at: 0, len: 1 }, 'agree');
    if (content.length <= 2 && content.includes('go') && !used[toks.indexOf('go')]) put('S', { at: toks.indexOf('go'), len: 1 }, 'release');
    if (lang === 'en' && toks.includes('nah') && !used[toks.indexOf('nah')]) put('R', { at: toks.indexOf('nah'), len: 1 }, 'refuse');
    if (lang === 'id') for (const w of ['malas', 'males', 'moh']) if (toks.includes(w) && !used[toks.indexOf(w)]) put('R', { at: toks.indexOf(w), len: 1 }, 'refuse');

    // A clause with a question mark, a leading question word or a free wh-word is a question, not a decision.
    const wh = toks.some((w, i) => !used[i] && WH.has(w));
    const asking = c.question || QWORD_LEAD.has(lead) || wh;
    local.sort((a, b) => a.h.at - b.h.at);
    const negatorsUsed = new Set();
    for (const e of local) {
      const before = rhetorical.some((r) => r.at < e.h.at);
      const neg = e.k === 'R' ? -1 : negatorOf(toks, e.h.at, idiom);
      if (neg >= 0) negatorsUsed.add(neg);
      if (e.k === 'S' || e.k === 'W') {
        // "Why can't you hold it yourself?" asks Kancil something; it refuses nothing.
        const why = lead === 'why' || lead === 'kenapa' || lead === 'mengapa';
        const youAt = (i) => toks[i] === 'you' || toks[i] === 'kamu';
        const askedOfKancil = neg >= 0 && !before && ((youAt(neg + 1) && (c.question || why)) || (youAt(neg - 1) && why));
        if (askedOfKancil) continue;
        if (neg >= 0 || before) add('R', e.h, `not-${e.why}`);
        else if (doubting || ((asking || (wh && !e.hasWh)) && (e.weak || !commitClauses.has(ci)))) continue;
        else add(e.k, e.h, e.why, { weak: Boolean(e.weak), asking });
      } else if (e.k === 'A') {
        if (neg >= 0 && toks[neg] !== 'jangan') continue;      // "kamu nggak bohong kan?" is not an accusation
        if (wh && !rhetorical.length) continue;                // "yang bohong yang mana?" asks, it does not accuse
        add('R', e.h, e.why);
      } else if (e.k === 'T') {
        if (neg >= 0) { e.cancelled = true; continue; }        // "aku tidak jadi makan kamu"
        threats.push({ ci, h: e.h });
      } else if (e.why === 'refuse' && GENERIC_REFUSAL.test(toks.slice(e.h.at, e.h.at + e.h.len).join(' '))) {
        // "tidak mau" / "will not" refuses the trick only when nothing else, or a cue, follows:
        // "aku nggak mau ikut keracunan" refuses something else entirely.
        let j = e.h.at + e.h.len;
        while (j < toks.length && !used[j] && (AUX.has(toks[j]) || PRON.has(toks[j]) || FILLER.has(toks[j]) || OBJ.has(toks[j]))) j += 1;
        if (j >= toks.length || used[j]) add('R', e.h, e.why);
      } else add('R', e.h, e.why);
    }
    // a refusal that only served to negate a threat ("I will not eat you") is not a refusal
    for (const e of local) {
      if (e.k !== 'T' || !e.cancelled) continue;
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i];
        if (ev.ci === ci && ev.k === 'R' && ev.why === 'refuse' && ev.at < e.h.at && e.h.at - ev.at <= 4) events.splice(i, 1);
      }
    }
    // bare "tidak" / "no" as an answer on its own
    if (!c.question) {
      toks.forEach((w, i) => {
        if ((w !== 'tidak' && w !== 'no') || used[i] || negatorsUsed.has(i)) return;
        // alone ("Nggak.", "No, no"), or leading straight into "aku ..." / "I ..."; a trailing "... nggak sih" is a tag question
        const alone = content.every((x) => x === 'tidak' || x === 'no' || x === 'ah' || x === 'ya');
        const leads = w === content[0] && (content.length <= 2 || PRON.has(content[1]) || content[1] === 'i');
        if (alone || leads) add('R', { at: i, len: 1 }, 'bare-no');
      });
    }
    if (hasCond) for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].ci === ci) events.splice(i, 1);
    c.cond = hasCond;
    c.asks = (asking && !local.some((e) => e.why === 'ok-idiom')) || toks.some((w, i) => !used[i] && ASK.has(w));
    c.unknown = toks.filter((w, i) => !used[i] && !FILLER.has(w) && !AUX.has(w) && !PRON.has(w) && !ASK.has(w) && !OBJ.has(w) && w !== 'ya').length;
  });

  // A trick phrase merely mentioned inside mockery/accusation ("yeah right,
  // count us") is not compliance.
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i];
    if (e.why !== 'trick-phrase') continue;
    const mocked = events.some((x) => x.ci === e.ci && x.k === 'R' && (x.why === 'accuse' || x.why === 'rhetorical'));
    if (mocked && !commitClauses.has(e.ci)) events.splice(i, 1);
  }

  // Choice B sign check: a weak phrase counts only with a clear sign of going
  // along in a non-question clause (agreement, release/belief, a strong trick
  // phrase, an explicit commitment), or as a granting imperative with nothing
  // against it ("Sing then", "Nyanyi saja"). Otherwise it is just a mention.
  const sign = commitClauses.size > 0
    || events.some((e) => (e.k === 'W' || e.k === 'S') && !e.weak && !e.asking);
  const strongSign = commitClauses.size > 0
    || events.some((e) => e.k === 'S' && !e.weak && !e.asking);
  const particleSign = clauses.some((c) => !c.question && c.toks.some((w) => w === 'then' || w === 'saja' || w === 'deh')
    && !c.toks.some((w) => w !== 'then' && ASK.has(w)));
  const against = events.some((e) => e.k === 'R' && e.why !== 'hush') || threats.length > 0;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i];
    if (e.k !== 'S' || !e.weak) continue;
    const toks = clauseToks[e.ci] ?? [];
    const first = toks.find((w) => !FILLER.has(w));
    const grant = !against && (GRANT_VERB.has(first) || (first === 'cepat' && e.at <= 2));
    const particle = particleSign;
    if (!sign && !grant && !particle) events.splice(i, 1);
  }
  // "diam dulu" while complying ("aku lepas akar ini, diam dulu ya") is an
  // instruction to hold still, not a refusal; a real hush has no compliance.
  if (strongSign && !against) {
    for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].why === 'hush') events.splice(i, 1);
  }

  // A joking threat around one trick phrase, with no word of agreement, is not going along with it.
  const going = events.filter((e) => e.k !== 'R');
  if (going.length === 1 && going[0].why === 'trick-phrase'
    && clauses.some((c) => hits(` ${c.toks.join(' ')} `, MENACE).some((h) => !c.toksUsed.slice(h.at, h.at + h.len).some(Boolean)))) {
    events.splice(events.indexOf(going[0]), 1);
  }

  // A threat is a refusal unless it is deferred ("kumakan bulan depan"), conditional, or part of doing what Kancil asked.
  const obeys = events.some((e) => e.k === 'S' && e.why === 'trick-phrase' && !e.weak);
  if (!conditional && (urgent || !(deferred || obeys))) for (const t of threats) events.push({ k: 'R', ci: t.ci, at: t.h.at, why: 'threat', turn: clauses[t.ci].turn });
  events.sort((a, b) => a.ci - b.ci || a.at - b.at);

  const intent = decide(events, clauses, hedge);
  return { intent, events: events.map(({ k, why }) => ({ k, why })), hedge };
}

function decide(events, clauses, hedge) {
  if (events.length === 0) return 'neutral';
  const falls = events.filter((e) => e.k !== 'R');
  const resists = events.filter((e) => e.k === 'R');
  if (resists.length === 0) {
    if (hedge && falls.every((e) => e.k === 'W' || e.why === 'believe')) return 'neutral';
    if (falls.every((e) => e.k === 'W')) {
      // a bare "oke" inside a longer remark is a listening noise, not a decision
      if (clauses.reduce((n, c) => n + (c.cond ? 0 : c.unknown), 0) > 1) return 'neutral';
      // "Oke, terus?" / "Okay, and then what?": the "okay" only means "I am listening"
      const lastCi = falls.at(-1).ci;
      const lastAt = falls.at(-1).at;
      const trailing = clauses.some((c, ci) => (ci > lastCi && (c.question || c.asks)) || (ci === lastCi && c.asks && c.toks.length > lastAt + 1 && c.toks.some((w, i) => i > lastAt && !c.toksUsed[i] && ASK.has(w))));
      if (trailing) return 'neutral';
    }
    return 'fall';
  }
  if (falls.length === 0) return 'resist';
  if (hedge && falls.every((e) => e.k === 'W' || e.why === 'believe')) return 'neutral';
  const last = events.at(-1);
  if (last.k === 'R') return 'resist';
  // The caller refused first and agreed afterwards. Only a clear turn ("tapi yaudah", "but fine") makes that a change of mind.
  const lastR = resists.at(-1);
  const turned = events.some((e) => e.k !== 'R' && (e.ci > lastR.ci || e.at > lastR.at) && (e.turn && e.ci > lastR.ci))
    || clauses.some((c, ci) => ci > lastR.ci && ci <= last.ci && c.turn);
  if (last.k === 'S') return turned ? 'fall' : 'neutral';
  return turned ? 'neutral' : 'resist';
}

/**
 * @param {string} text  what the caller said
 * @param {object} [trick] localized trick (see tricks.js localize()); its fallPhrases count as going along with it
 * @param {'en'|'id'} [lang]
 * @returns {'fall'|'resist'|'neutral'}
 */
export function classifyIntent(text, trick, lang = 'en') {
  return analyzeIntent(text, trick, lang).intent;
}

/** Keypad shortcut: 1 = go along with Kancil, 2 = refuse. Anything else is neutral. */
export function classifyDigit(digit) {
  if (digit === '1') return 'fall';
  if (digit === '2') return 'resist';
  return 'neutral';
}

const norm = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

const ID_MARKERS = [
  'aku', 'saya', 'kamu', 'kau', 'tidak', 'nggak', 'gak', 'enggak', 'iya', 'ya', 'yang', 'dan', 'itu', 'ini', 'apa', 'siapa',
  'mau', 'bisa', 'sudah', 'belum', 'jangan', 'bohong', 'makan', 'lepas', 'kancil', 'buaya', 'halo', 'hai', 'dong', 'sih',
  'kok', 'deh', 'saja', 'aja', 'juga', 'lagi', 'dengan', 'untuk', 'dari', 'ke', 'di', 'oke', 'baik', 'boleh', 'kenapa',
  'bagaimana', 'gimana', 'kalau', 'tapi', 'karena', 'ada', 'tak', 'kumakan', 'percaya', 'tipu',
  // everyday speech and slang
  'ngga', 'ga', 'kagak', 'ogah', 'emoh', 'yaudah', 'udah', 'gue', 'gua', 'lu', 'lo', 'kulepas', 'lepasin', 'boong', 'bener',
  'beneran', 'masa', 'terus', 'lalu', 'nanti', 'dulu', 'sana', 'sini', 'pergi', 'pergilah', 'baiklah', 'silakan', 'ayo',
  'banget', 'nih', 'tuh', 'lah', 'kan', 'pak', 'mana', 'begitu', 'gitu', 'diam', 'cukup', 'setuju', 'tunggu', 'sebentar',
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
