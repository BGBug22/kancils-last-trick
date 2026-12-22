// Kancil's repertoire, in English ("en") and Indonesian ("id").
// Each trick has a premise for the LLM plus fully scripted lines used by the
// mock LLM and as a fallback when the real LLM is slow or down.

export const LANGS = ['en', 'id'];

const RAW = [
  {
    key: 'royal-count',
    en: {
      name: 'The royal crocodile count',
      premise: 'The King is throwing a feast for every crocodile in the river, and sent Kancil to count them. He cannot count them unless they line up across the river, nose to tail.',
      ask: 'Let go and call the other crocodiles to line up across the river so Kancil can count them.',
      fallPhrases: ['line up', 'call them', 'call my friends', 'count us', 'count them', 'start counting'],
      pitch: 'The King sent me. He is throwing a feast for every crocodile in this river. I only need to count you all. Call your friends and line up, nose to tail, yes?',
      press: 'The King hates a wrong number, Pak Buaya. No count, no feast. Just line them up and I will be quick.',
      escape: 'One, two, three, hop, hop, hop, and thank you for the bridge! Tell the King that Kancil says hello!',
    },
    id: {
      name: 'Hitungan buaya untuk Raja',
      premise: 'Raja mengadakan pesta untuk semua buaya di sungai dan mengutus Kancil menghitung mereka. Kancil tidak bisa menghitung kalau para buaya tidak berjajar melintang di sungai.',
      ask: 'Melepaskan Kancil dan memanggil buaya lain untuk berjajar di sungai supaya bisa dihitung.',
      fallPhrases: ['berjajar', 'berbaris', 'panggil teman', 'kupanggil', 'hitung kami', 'hitung saja', 'mulai hitung'],
      pitch: 'Aku diutus Raja. Raja mau mengadakan pesta untuk semua buaya di sungai ini. Aku cuma perlu menghitung kalian. Panggil teman-temanmu, lalu berjajar ya?',
      press: 'Raja tidak suka hitungan yang salah, Pak Buaya. Tidak dihitung, tidak ada pesta. Berjajar saja, aku hitung cepat.',
      escape: 'Satu, dua, tiga, lompat, lompat, lompat, terima kasih jembatannya! Salam dari Kancil untuk Raja!',
    },
  },
  {
    key: 'tree-root',
    en: {
      name: 'That is a tree root',
      premise: 'Kancil insists the crocodile is biting an old tree root, not his leg. His real leg, he says, is the one he is waving right over there.',
      ask: 'Let go of the "root" to bite the "real" leg instead.',
      fallPhrases: ['let go of the root', 'bite the other', 'which leg', 'show me your leg', 'other leg'],
      pitch: 'Ha! Poor Pak Buaya. You are chewing on an old tree root. My leg is over here, see? Let go of that stick and try the real one.',
      press: 'Does a leg taste like wood, Pak Buaya? Go on, spit out the root. The real leg is waiting.',
      escape: 'Fooled you! That was my leg all along. Enjoy your stick, Pak Buaya!',
    },
    id: {
      name: 'Itu akar pohon',
      premise: 'Kancil bersikeras bahwa yang digigit buaya itu akar pohon tua, bukan kakinya. Kakinya yang asli, katanya, yang sedang ia goyang-goyangkan di sebelah sana.',
      ask: 'Melepas "akar" itu untuk menggigit kaki yang "asli".',
      fallPhrases: ['lepas akar', 'kulepas akar', 'gigit yang lain', 'kaki yang mana', 'mana kakimu', 'kaki satunya'],
      pitch: 'Ha! Kasihan Pak Buaya. Yang kamu gigit itu akar pohon tua. Kakiku di sebelah sini, lihat? Lepaskan kayu itu, coba yang asli.',
      press: 'Masa kaki rasanya seperti kayu, Pak Buaya? Ayo, lepeh akarnya. Kaki yang asli sudah menunggu.',
      escape: 'Kena tipu! Itu memang kakiku dari tadi. Selamat makan kayu, Pak Buaya!',
    },
  },
  {
    key: 'ginger-salt',
    en: {
      name: 'Needs ginger and salt',
      premise: 'Kancil explains that mouse-deer meat is bitter and gives a stomach ache unless cooked with ginger and salt from the village. He kindly offers to wait right here.',
      ask: 'Go to the village to fetch ginger and salt while Kancil "waits".',
      fallPhrases: ['fetch', 'get the ginger', 'get ginger', 'get the salt', 'go to the village', 'wait here', 'stay here'],
      pitch: 'Eat me raw? Your poor stomach. Mouse-deer is bitter without ginger and salt. The village is close. Go and fetch some. I will wait right here, I promise.',
      press: 'I am only thinking of your belly, Pak Buaya. A little ginger, a pinch of salt. I will not move a hoof.',
      escape: 'Take your time shopping, Pak Buaya! I will be waiting on the other side of the forest!',
    },
    id: {
      name: 'Harus pakai jahe dan garam',
      premise: 'Kancil menjelaskan bahwa daging kancil pahit dan bikin sakit perut kalau tidak dimasak dengan jahe dan garam dari kampung. Ia dengan baik hati menawarkan diri menunggu di sini.',
      ask: 'Pergi ke kampung mengambil jahe dan garam sementara Kancil "menunggu".',
      fallPhrases: ['ambil jahe', 'ambil garam', 'kuambil', 'ke kampung', 'tunggu di sini', 'tunggu sini', 'jangan ke mana'],
      pitch: 'Dimakan mentah? Kasihan perutmu. Daging kancil pahit kalau tidak pakai jahe dan garam. Kampung dekat. Ambil dulu sana. Aku tunggu di sini, janji.',
      press: 'Aku cuma memikirkan perutmu, Pak Buaya. Sedikit jahe, sejumput garam. Aku tidak akan bergeser sedikit pun.',
      escape: 'Belanjanya santai saja, Pak Buaya! Aku tunggu di seberang hutan!',
    },
  },
  {
    key: 'kings-gong',
    en: {
      name: "The King's golden gong",
      premise: "Kancil whispers that the King's golden gong hangs in the tree right behind the crocodile, and whoever strikes it once is granted a wish.",
      ask: 'Turn around to look at the gong behind him.',
      fallPhrases: ['turn around', 'look behind', 'where is it', 'where is the gong', 'strike it', 'hit the gong', 'let me see'],
      pitch: "Ssst, Pak Buaya. Do not move too fast. The King's golden gong is hanging right behind you. One strike, one wish. Turn around and look.",
      press: 'It is right there, shining. A wish, Pak Buaya! You could wish for ten mouse-deer. Just turn your head.',
      escape: 'That gong is a wasp nest, Pak Buaya! Do not strike it! Too late, I am gone!',
    },
    id: {
      name: 'Gong emas milik Raja',
      premise: 'Kancil berbisik bahwa gong emas milik Raja tergantung di pohon tepat di belakang buaya, dan siapa pun yang memukulnya sekali akan dikabulkan satu permintaannya.',
      ask: 'Menoleh ke belakang untuk melihat gong itu.',
      fallPhrases: ['menoleh', 'lihat ke belakang', 'kulihat', 'mana gongnya', 'di mana gong', 'pukul gong', 'kupukul', 'coba lihat'],
      pitch: 'Ssst, Pak Buaya. Jangan bergerak cepat-cepat. Gong emas milik Raja tergantung tepat di belakangmu. Sekali pukul, satu permintaan terkabul. Coba menoleh.',
      press: 'Itu di sana, berkilau. Satu permintaan, Pak Buaya! Kamu bisa minta sepuluh ekor kancil. Menoleh saja sebentar.',
      escape: 'Gong itu sarang tawon, Pak Buaya! Jangan dipukul! Terlambat, aku sudah pergi!',
    },
  },
  {
    key: 'poison-berries',
    en: {
      name: 'The poison berries',
      premise: 'Kancil confesses he ate poison berries this morning. Anyone who eats him will be sick by sunset. He needs to go and find the antidote leaf first, then he will come back.',
      ask: 'Let Kancil go to find the antidote leaf.',
      fallPhrases: ['antidote', 'find the leaf', 'go find', 'come back after', 'cure'],
      pitch: 'Pak Buaya, I must be honest. I ate poison berries this morning. Eat me and you will be sick by sunset. Let me fetch the antidote leaf. Then I come back, clean and tasty.',
      press: 'My tongue is already going numb, Pak Buaya. Do you want that in your belly? Just one leaf, and I return.',
      escape: 'The antidote for foolishness has not been found yet, Pak Buaya! Goodbye!',
    },
    id: {
      name: 'Buah beracun',
      premise: 'Kancil mengaku tadi pagi memakan buah beracun. Siapa pun yang memakannya akan sakit sebelum matahari terbenam. Ia harus mencari daun penawar dulu, lalu akan kembali.',
      ask: 'Melepaskan Kancil untuk mencari daun penawar.',
      fallPhrases: ['penawar', 'cari daun', 'cari obat', 'carilah', 'kembali lagi'],
      pitch: 'Pak Buaya, aku harus jujur. Tadi pagi aku makan buah beracun. Makan aku, kamu sakit sebelum matahari terbenam. Biar kucari daun penawar dulu. Nanti aku kembali, bersih dan lezat.',
      press: 'Lidahku sudah mulai kebas, Pak Buaya. Mau yang begini masuk perutmu? Selembar daun saja, lalu aku kembali.',
      escape: 'Penawar untuk kebodohan belum ditemukan, Pak Buaya! Selamat tinggal!',
    },
  },
  {
    key: 'falling-sky',
    en: {
      name: 'The sky is falling',
      premise: 'Kancil says the big rock on the riverbank is the only thing holding up the sky, and it is slipping. Someone strong must hold it with both jaws while Kancil runs for help.',
      ask: 'Hold the rock with his jaws (which means letting go of Kancil).',
      fallPhrases: ['hold the rock', 'hold it', 'i will hold', "i'll hold", 'get help', 'run for help'],
      pitch: 'Pak Buaya, look at that rock! It is holding up the sky, and it is slipping. Only strong jaws can hold it. Hold the rock, quick, and I will run for help!',
      press: 'Did you feel that? The sky moved. You are the strongest in the river. Hold the rock, Pak Buaya!',
      escape: 'Hold it tight, Pak Buaya! The sky is counting on you! I may be a while!',
    },
    id: {
      name: 'Langit mau runtuh',
      premise: 'Kancil berkata batu besar di tepi sungai itu satu-satunya penyangga langit, dan batu itu mulai bergeser. Harus ada yang kuat menahannya dengan rahang sementara Kancil lari mencari bantuan.',
      ask: 'Menahan batu dengan rahangnya (artinya melepaskan Kancil).',
      fallPhrases: ['tahan batu', 'kutahan', 'aku tahan', 'cari bantuan', 'panggil bantuan'],
      pitch: 'Pak Buaya, lihat batu itu! Batu itu penyangga langit, dan sudah mulai bergeser. Cuma rahang yang kuat bisa menahannya. Tahan batunya, cepat, aku lari cari bantuan!',
      press: 'Terasa tidak? Langitnya bergerak. Kamu yang paling kuat di sungai ini. Tahan batunya, Pak Buaya!',
      escape: 'Tahan yang kuat, Pak Buaya! Langit mengandalkanmu! Aku mungkin agak lama!',
    },
  },
  {
    key: 'durian-season',
    en: {
      name: 'Fatter next month',
      premise: 'Kancil points out how thin he is. Durian season starts next month. If the crocodile lets him go now, he will come back twice as fat.',
      ask: 'Let Kancil go now and eat him next month.',
      fallPhrases: ['next month', 'come back fatter', 'come back', 'fatten', 'after durian'],
      pitch: 'Look at me, Pak Buaya. Skin and bones. Durian season is next month. Let me go now, and I come back twice as fat. A smart crocodile waits.',
      press: 'One bite today, or a full belly next month. You are a patient hunter, are you not?',
      escape: 'See you next month, Pak Buaya! Or the month after. Or never!',
    },
    id: {
      name: 'Bulan depan lebih gemuk',
      premise: 'Kancil menunjukkan betapa kurus dirinya. Musim durian mulai bulan depan. Kalau buaya melepasnya sekarang, ia akan kembali dua kali lebih gemuk.',
      ask: 'Melepaskan Kancil sekarang dan memakannya bulan depan.',
      fallPhrases: ['bulan depan', 'kembali lagi', 'lebih gemuk', 'gemukkan', 'habis durian', 'kutunggu'],
      pitch: 'Lihat aku, Pak Buaya. Tinggal kulit dan tulang. Bulan depan musim durian. Lepaskan aku sekarang, nanti aku kembali dua kali lebih gemuk. Buaya pintar itu sabar.',
      press: 'Segigit hari ini, atau kenyang bulan depan. Kamu pemburu yang sabar, kan?',
      escape: 'Sampai jumpa bulan depan, Pak Buaya! Atau bulan depannya lagi. Atau tidak sama sekali!',
    },
  },
  {
    key: 'bigger-crocodile',
    en: {
      name: 'The bigger crocodile',
      premise: 'Kancil says a much bigger crocodile is in the water right now, claiming this river and this dinner as his own. The caller can see him by looking down into the water.',
      ask: 'Let go to face the "bigger crocodile" (his own reflection).',
      fallPhrases: ['where is he', 'look in the water', 'i will fight', "i'll fight", 'show me', 'who is he'],
      pitch: 'Pak Buaya, do not look now. A bigger crocodile is in the water. He says this river is his, and so am I. Look down, he is staring at you.',
      press: 'He is laughing at you, Pak Buaya. Will you let him? Look into the water and tell him who is boss.',
      escape: 'That was your own reflection, Pak Buaya! Fight him well!',
    },
    id: {
      name: 'Buaya yang lebih besar',
      premise: 'Kancil berkata ada buaya yang jauh lebih besar di dalam air sekarang, mengaku sungai ini dan santapan ini miliknya. Penelepon bisa melihatnya dengan menunduk ke air.',
      ask: 'Melepas gigitan untuk menghadapi "buaya yang lebih besar" (bayangannya sendiri).',
      fallPhrases: ['mana dia', 'di mana dia', 'lihat ke air', 'kulawan', 'aku lawan', 'tunjukkan', 'siapa dia'],
      pitch: 'Pak Buaya, jangan menoleh dulu. Ada buaya yang lebih besar di dalam air. Katanya sungai ini miliknya, aku juga. Coba lihat ke bawah, dia sedang menatapmu.',
      press: 'Dia menertawakanmu, Pak Buaya. Kamu diam saja? Lihat ke air, tunjukkan siapa yang berkuasa.',
      escape: 'Itu bayanganmu sendiri, Pak Buaya! Selamat berkelahi!',
    },
  },
];

// The final round always uses one of these: Kancil's last trick.
const RAW_LAST = [
  {
    key: 'last-song',
    last: true,
    en: {
      name: 'The farewell song',
      premise: 'Kancil gives up. His only last wish is to sing his farewell song, but he can only sing properly standing on the riverbank, so the jaws must open for one breath.',
      ask: 'Grant the last wish and open his jaws so Kancil can sing.',
      fallPhrases: ['sing', 'last wish', 'one song', 'farewell song'],
      pitch: 'You win, Pak Buaya. No more tricks. One last wish. Let me sing my farewell song. I can only sing standing up. Open your jaws for one breath, please?',
      press: 'Even the King grants a last wish. One small song, Pak Buaya, and then I am yours.',
      escape: 'La la la, goodbye! That was the song, Pak Buaya, and it was a short one!',
    },
    id: {
      name: 'Lagu perpisahan',
      premise: 'Kancil menyerah. Permintaan terakhirnya hanya menyanyikan lagu perpisahan, tetapi ia hanya bisa bernyanyi sambil berdiri di tepi sungai, jadi rahang buaya harus dibuka sebentar.',
      ask: 'Mengabulkan permintaan terakhir dan membuka rahang supaya Kancil bisa bernyanyi.',
      fallPhrases: ['nyanyi', 'bernyanyi', 'permintaan terakhir', 'satu lagu', 'lagu perpisahan'],
      pitch: 'Kamu menang, Pak Buaya. Tidak ada tipuan lagi. Satu permintaan terakhir. Izinkan aku menyanyikan lagu perpisahan. Aku cuma bisa bernyanyi sambil berdiri. Buka rahangmu sebentar saja, ya?',
      press: 'Raja pun mengabulkan permintaan terakhir. Satu lagu pendek, Pak Buaya, sesudah itu aku milikmu.',
      escape: 'La la la, selamat tinggal! Itu lagunya, Pak Buaya, dan memang pendek!',
    },
  },
  {
    key: 'honest-kancil',
    last: true,
    en: {
      name: 'The honest mouse-deer',
      premise: 'Kancil admits every word so far was a lie. He argues that since he has now told the truth, an honest crocodile should reward an honest mouse-deer by letting him go.',
      ask: 'Reward his honesty by letting him go.',
      fallPhrases: ['reward', 'i respect', 'fair enough'],
      pitch: 'Fine. The truth. Every word I said was a lie. There, I am honest now. And an honest crocodile rewards an honest mouse-deer. Yes?',
      press: 'I have never been this honest, Pak Buaya. It hurts. Surely that is worth one small leg?',
      escape: 'And that was a lie too, Pak Buaya! Thank you for your honesty!',
    },
    id: {
      name: 'Kancil yang jujur',
      premise: 'Kancil mengaku semua ucapannya tadi bohong. Ia berdalih, karena sekarang sudah berkata jujur, buaya yang jujur pantas menghadiahi kancil yang jujur dengan melepaskannya.',
      ask: 'Menghadiahi kejujurannya dengan melepaskannya.',
      fallPhrases: ['hadiah', 'kuhargai', 'aku hargai', 'adil juga'],
      pitch: 'Baiklah. Yang sebenarnya. Semua ucapanku tadi bohong. Nah, sekarang aku jujur. Buaya yang jujur menghadiahi kancil yang jujur. Ya, kan?',
      press: 'Aku belum pernah sejujur ini, Pak Buaya. Rasanya sakit. Masa itu tidak seharga satu kaki kecil?',
      escape: 'Dan itu juga bohong, Pak Buaya! Terima kasih atas kejujuranmu!',
    },
  },
  {
    key: 'count-to-ten',
    last: true,
    en: {
      name: 'Eyes closed, count to ten',
      premise: 'Kancil offers a bet: the crocodile closes his eyes and counts to ten. If Kancil is still there, he can be eaten without any complaint.',
      ask: 'Close his eyes and count to ten.',
      fallPhrases: ['close my eyes', 'count to ten', 'one two three', 'i will count', "i'll count"],
      pitch: 'A bet, Pak Buaya. Close your eyes and count to ten. If I am still here, eat me. I will not complain. A brave crocodile is not afraid of ten numbers.',
      press: 'Only ten, Pak Buaya. Or can you not count that far? I can help.',
      escape: 'Eight, nine, ten, and I am on the other side! You count beautifully, Pak Buaya!',
    },
    id: {
      name: 'Tutup mata, hitung sampai sepuluh',
      premise: 'Kancil menawarkan taruhan: buaya menutup mata dan menghitung sampai sepuluh. Kalau Kancil masih di situ, ia boleh dimakan tanpa protes.',
      ask: 'Menutup mata dan menghitung sampai sepuluh.',
      fallPhrases: ['tutup mata', 'kututup mata', 'hitung sampai sepuluh', 'satu dua tiga', 'kuhitung', 'aku hitung'],
      pitch: 'Taruhan, Pak Buaya. Tutup matamu, hitung sampai sepuluh. Kalau aku masih di sini, makan saja. Aku tidak akan protes. Buaya pemberani tidak takut sepuluh angka.',
      press: 'Cuma sepuluh, Pak Buaya. Atau kamu tidak bisa menghitung sejauh itu? Aku bisa bantu.',
      escape: 'Delapan, sembilan, sepuluh, dan aku sudah di seberang! Hitunganmu merdu sekali, Pak Buaya!',
    },
  },
];

// The identifier lives under `key` in the tables above because `id` is also the Indonesian language code.
const shape = (t) => ({ id: t.key, last: Boolean(t.last), text: { en: t.en, id: t.id } });
export const TRICKS = RAW.map(shape);
export const LAST_TRICKS = RAW_LAST.map(shape);

/** Flatten one trick to a single language: { id, last, lang, name, premise, ask, fallPhrases, pitch, press, escape }. */
export function localize(trick, lang = 'en') {
  if (!trick) return null;
  const l = LANGS.includes(lang) ? lang : 'en';
  return { id: trick.id, last: trick.last, lang: l, ...trick.text[l] };
}

const byId = new Map([...TRICKS, ...LAST_TRICKS].map((t) => [t.id, t]));
export const trickById = (id) => byId.get(id);
