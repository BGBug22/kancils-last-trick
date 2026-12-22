// Kancil's repertoire, in English ("en") and Indonesian ("id").
// Each trick has a premise for the LLM plus fully scripted lines used by the
// mock LLM and as a fallback when the real LLM is slow or down.

export const LANGS = ['en', 'id'];

const RAW = [
  {
    key: 'royal-count',
    en: {
      name: 'The royal crocodile count',
      premise: 'You claim the King sent you. The King is throwing a feast and sharing meat with every crocodile in this river, so you must count them first. Counting only works if they all line up from this bank to the far bank.',
      ask: 'He lets go of your leg, calls his friends, and they line up across the river to be counted.',
      fallPhrases: ['line up', 'lining up', 'call them', 'call my friends', 'call the others', 'call everyone', 'count us', 'count them', 'start counting', 'i will call', 'get the others'],
      pitch: 'The King sent me, Mister Crocodile. He is throwing a feast for every crocodile in this river. I only need to count you all. Call your friends and line up, nose to tail, yes?',
      press: 'The King hates a wrong number, Mister Crocodile. No count, no feast. Just line them up and I will be quick.',
      press2: 'Think of the meat, Mister Crocodile. Every crocodile counted, every crocodile fed. Shall I start with you?',
      escape: 'One, two, three, hop, hop, hop, and thank you for the bridge! Tell the King that Kancil says hello!',
    },
    id: {
      name: 'Menghitung buaya untuk Raja',
      premise: 'Kamu mengaku diutus Raja. Raja mau berpesta dan membagi daging untuk semua buaya di sungai ini, jadi kamu harus menghitung mereka dulu. Menghitungnya baru bisa kalau semua buaya berjajar dari tepi sini sampai tepi seberang.',
      ask: 'Dia melepas kakimu, memanggil teman-temannya, lalu mereka berjajar melintang di sungai untuk dihitung.',
      fallPhrases: ['berjajar', 'berbaris', 'baris', 'panggil teman', 'panggil teman teman', 'kupanggil', 'aku panggil', 'aku akan memanggil', 'memanggil teman', 'memanggil yang lain', 'panggil yang lain', 'panggil semua', 'hitung kami', 'hitung saja', 'mulai hitung', 'hitunglah'],
      pitch: 'Jangan dimakan dulu, Pak Buaya, aku ini utusan Raja. Raja mau bagi-bagi daging untuk semua buaya di sungai ini. Tugasku menghitung kalian. Panggil teman-temanmu, lalu berjajar sampai ke seberang, ya?',
      press: 'Kalau hitungannya salah, Raja marah, Pak Buaya. Tidak dihitung, tidak kebagian daging. Ayo berjajar dulu, aku hitungnya cepat kok.',
      press2: 'Pikirkan dagingnya, Pak Buaya. Semua buaya dihitung, semua kebagian. Kumulai dari kamu, ya?',
      escape: 'Satu, dua, tiga, lompat, lompat, sampai di seberang! Terima kasih jembatannya, Pak Buaya! Dagingnya tidak ada!',
    },
  },
  {
    key: 'tree-root',
    en: {
      name: 'That is a tree root',
      premise: 'You giggle as if it tickles. You say what he is biting is not your leg, only a hard old tree root. Your real leg, you say, is the one you are waving beside it. If he wants meat, he must let go of the root first, then bite the real leg. In truth he is biting your leg, but that must never be said aloud.',
      ask: 'He lets go of the "root" so he can bite the "real" leg.',
      fallPhrases: ['let go of the root', 'bite the other', 'which leg', 'show me your leg', 'other leg', 'the other one', 'real leg', 'real one', 'spit it out', 'drop the root', 'drop the stick'],
      pitch: 'Ha! Poor Mister Crocodile. You are chewing on an old tree root. My leg is over here, see? Let go of that stick and try the real one.',
      press: 'Does a leg taste like wood, Mister Crocodile? Go on, spit out the root. The real leg is waiting.',
      press2: 'Wood is for beavers, Mister Crocodile. You are a hunter, not a carpenter. Spit it out and bite properly.',
      escape: 'Fooled you! That was my leg all along. Enjoy your stick, Mister Crocodile!',
    },
    id: {
      name: 'Yang digigit cuma akar',
      premise: 'Kamu pura-pura tertawa geli, tapi jangan langsung membongkar. Urutannya bertahap: mula-mula mengaku kalah dan minta belas kasihan sebentar, lalu baru menunjuk bahwa yang dia gigit itu bukan kakimu, cuma akar pohon tua yang keras. Kakimu yang asli, katamu, yang sedang kamu goyang-goyangkan di sebelahnya. Kalau mau daging, dia harus melepas akar itu dulu, baru menggigit kaki yang asli. Sebenarnya yang dia gigit memang kakimu, tapi itu jangan sampai terucap.',
      ask: 'Dia melepas gigitannya dari "akar" itu supaya bisa menggigit kaki yang "asli".',
      fallPhrases: ['lepas akar', 'kulepas akar', 'gigit yang lain', 'kaki yang mana', 'mana kakimu', 'mana kaki', 'mana yang asli', 'kaki satunya', 'yang satunya', 'kaki yang asli', 'kaki asli', 'yang asli', 'kulepeh', 'aku lepeh', 'ganti gigit'],
      pitch: 'Ampun, Pak Buaya, aku kalah, tapi dengarkan dulu sebentar. Hihihi, yang kamu gigit itu bukan kakiku. Itu cuma akar pohon tua. Kakiku yang asli yang ini, nih, kugoyang-goyangkan. Lepas dulu akarnya, baru gigit yang asli.',
      press: 'Coba rasakan baik-baik, Pak Buaya. Keras dan pahit, kan? Itu kayu, bukan daging. Kakiku yang empuk ada di sebelahnya, nih. Lepas saja akarnya.',
      press2: 'Kayu itu makanan berang-berang, Pak Buaya. Kamu ini pemburu, bukan tukang kayu. Lepeh saja sekarang, lalu gigit yang benar.',
      escape: 'Kena kamu, Pak Buaya! Yang tadi itu memang kakiku! Sekarang gigit saja akar sungguhan!',
    },
  },
  {
    key: 'ginger-salt',
    en: {
      name: 'Needs ginger and salt',
      premise: 'You say mouse-deer meat is bitter and gives a stomach ache when eaten raw. It must be seasoned with ginger and salt first, and the seasoning is in the village nearby. You promise to wait right here while he fetches it.',
      ask: 'He lets you go and fetches ginger and salt from the village while you "wait".',
      fallPhrases: ['fetch', 'get the ginger', 'get ginger', 'get the salt', 'get some', 'go to the village', 'wait here', 'stay here', 'stay put', 'be right back', 'i will be back', 'do not move', 'i will get', 'i will go'],
      pitch: 'Eat me raw, Mister Crocodile? Your poor stomach. Mouse-deer is bitter without ginger and salt. The village is close, so go and fetch some. I will wait right here, I promise.',
      press: 'I am only thinking of your belly, Mister Crocodile. A little ginger, a pinch of salt. I will not move a hoof.',
      press2: 'One quick trip, Mister Crocodile. Ginger for the bite, salt for the taste. I will sit here and hum.',
      escape: 'Take your time shopping, Mister Crocodile! I will be waiting on the other side of the forest!',
    },
    id: {
      name: 'Harus pakai jahe dan garam',
      premise: 'Kamu bilang daging kancil itu pahit dan bikin sakit perut kalau dimakan mentah. Harus dibumbui jahe dan garam dulu, dan bumbunya ada di kampung dekat situ. Kamu berjanji menunggu di tempat sementara dia mengambilnya.',
      ask: 'Dia melepasmu dan pergi ke kampung mengambil jahe dan garam, sementara kamu "menunggu".',
      fallPhrases: ['ambil jahe', 'ambil garam', 'kuambil', 'kuambilkan', 'aku ambil', 'aku ambilkan', 'cari jahe', 'cari garam', 'beli jahe', 'beli garam', 'ke kampung', 'tunggu di sini', 'tunggu sini', 'tunggu ya', 'jangan ke mana', 'jangan kabur', 'jangan lari', 'aku pergi dulu', 'aku berangkat'],
      pitch: 'Mau makan aku mentah-mentah, Pak Buaya? Aduh, kasihan perutmu. Daging kancil itu pahit kalau tidak pakai jahe dan garam. Ambil dulu di kampung sana, aku tunggu di sini. Janji.',
      press: 'Aku cuma kasihan sama perutmu, Pak Buaya. Sedikit jahe, sejumput garam, pasti lebih enak. Aku tidak akan ke mana-mana.',
      press2: 'Sebentar saja perginya, Pak Buaya. Jahe biar hangat, garam biar gurih. Aku duduk di sini sambil bersenandung.',
      escape: 'Belanjanya pelan-pelan saja, Pak Buaya! Aku tunggu di seberang hutan, ya!',
    },
  },
  {
    key: 'kings-gong',
    en: {
      name: "The King's golden gong",
      premise: "You whisper that the King's golden gong hangs in the tree right behind him. Whoever strikes it once gets one wish granted. To see it, he has to turn around.",
      ask: 'He turns around to look at the gong, so his bite lets go.',
      fallPhrases: ['turn around', 'turning around', 'turn my head', 'look behind', 'looking behind', 'where is it', 'where is the gong', 'strike it', 'hit the gong', 'hit it', 'ring it', 'let me see', 'let me look', 'i will look', 'my wish', 'i wish for'],
      pitch: "Ssst, Mister Crocodile. Do not move too fast. The King's golden gong is hanging right behind you. One strike, one wish. Turn around and look.",
      press: 'It is right there, shining. A wish, Mister Crocodile! You could wish for ten mouse-deer. Just turn your head.',
      press2: 'One wish, Mister Crocodile. A whole river of mouse-deer, if you like. Just one look behind you.',
      escape: 'That gong is a wasp nest, Mister Crocodile! Do not strike it! Too late, I am gone!',
    },
    id: {
      name: 'Gong emas milik Raja',
      premise: 'Kamu berbisik bahwa gong emas milik Raja tergantung di pohon, tepat di belakang dia. Siapa yang memukulnya sekali, satu permintaannya terkabul. Untuk melihatnya dia harus menoleh ke belakang.',
      ask: 'Dia menoleh ke belakang untuk melihat gong itu, sehingga gigitannya lepas.',
      fallPhrases: ['menoleh', 'menengok', 'tengok', 'lihat ke belakang', 'lihat belakang', 'kulihat', 'aku lihat', 'mana gongnya', 'di mana gong', 'pukul gong', 'kupukul', 'aku pukul', 'coba lihat', 'permintaanku', 'aku minta'],
      pitch: 'Ssst, pelan-pelan, Pak Buaya. Di pohon belakangmu ada gong emas milik Raja. Sekali pukul, satu permintaan terkabul. Coba menoleh, lihat sendiri.',
      press: 'Itu, berkilau di belakangmu. Satu permintaan, Pak Buaya. Kamu bisa minta sepuluh ekor kancil yang gemuk. Menoleh sebentar saja.',
      press2: 'Satu permintaan, Pak Buaya. Seisi sungai penuh kancil juga boleh. Menoleh sekali saja, apa susahnya?',
      escape: 'Itu bukan gong, Pak Buaya, itu sarang tawon! Jangan dipukul, ya! Aku pamit dulu!',
    },
  },
  {
    key: 'poison-berries',
    en: {
      name: 'The poison berries',
      premise: 'You confess that this morning you ate poison berries by mistake. Anyone who eats you will be sick before sunset. You ask to be let go for a moment to find the antidote leaf, and you promise to come back.',
      ask: 'He lets you go so you can find the antidote leaf.',
      fallPhrases: ['antidote', 'find the leaf', 'get the leaf', 'go find', 'go get', 'come back after', 'come back when', 'cure', 'hurry back', 'be quick'],
      pitch: 'Mister Crocodile, I must be honest. I ate poison berries this morning. Eat me and you will be sick by sunset. Let me fetch the antidote leaf. Then I come back, clean and tasty.',
      press: 'My tongue is already going numb, Mister Crocodile. Do you want that in your belly? Just one leaf, and I return.',
      press2: 'Look at my eyes, Mister Crocodile. Already watering. One leaf, and I am safe to eat.',
      escape: 'The antidote for foolishness has not been found yet, Mister Crocodile! Goodbye!',
    },
    id: {
      name: 'Buah beracun',
      premise: 'Kamu mengaku tadi pagi salah makan buah beracun. Siapa pun yang memakanmu ikut sakit perut sebelum matahari terbenam. Kamu minta dilepas sebentar untuk mencari daun penawar, lalu berjanji kembali.',
      ask: 'Dia melepasmu supaya kamu bisa mencari daun penawar.',
      fallPhrases: ['penawar', 'ambil daunnya', 'ambil daun', 'cari daun', 'cari obat', 'carilah', 'kembali lagi', 'cepat kembali', 'cepat balik', 'balik lagi', 'jangan lama'],
      pitch: 'Aku harus jujur, Pak Buaya. Tadi pagi aku salah makan buah beracun. Kalau kamu makan aku sekarang, kamu ikut sakit perut. Lepas aku sebentar, kucari daun penawarnya. Nanti aku kembali, sudah bersih dan enak.',
      press: 'Lidahku sudah mulai kebas, Pak Buaya. Masa racun begini mau kamu telan? Cuma selembar daun, sesudah itu aku kembali.',
      press2: 'Lihat mataku, Pak Buaya. Sudah berair begini. Cuma selembar daun, sesudah itu aku aman dimakan.',
      escape: 'Sayang sekali, Pak Buaya, penawar untuk gampang percaya belum ada! Selamat tinggal!',
    },
  },
  {
    key: 'falling-sky',
    en: {
      name: 'The sky is falling',
      premise: 'You cry out that the big rock on the riverbank is holding up the sky, and it is starting to slip. Someone strong must hold it with his jaws. You will run and fetch help.',
      ask: 'He holds the rock with his jaws, which means letting go of your leg.',
      fallPhrases: ['hold the rock', 'hold it', 'holding it', 'holding the rock', 'i will hold', "i'll hold", 'i have got it', 'i got it', 'get help', 'run for help', 'go get help', 'hurry'],
      pitch: 'Mister Crocodile, look at that rock! It is holding up the sky, and it is slipping. Only strong jaws can hold it. Hold the rock, quick, and I will run for help!',
      press: 'Did you feel that? The sky moved. You are the strongest in the river. Hold the rock, Mister Crocodile!',
      press2: 'Hear that creak, Mister Crocodile? That is the sky slipping. Your jaws, quick, before it falls!',
      escape: 'Hold it tight, Mister Crocodile! The sky is counting on you! I may be a while!',
    },
    id: {
      name: 'Langit mau runtuh',
      premise: 'Kamu berseru bahwa batu besar di tepi sungai itu penyangga langit, dan batunya mulai bergeser. Harus ada yang kuat menahannya dengan rahang. Kamu sendiri mau lari mencari bantuan.',
      ask: 'Dia menahan batu itu dengan rahangnya, yang berarti melepas kakimu.',
      fallPhrases: ['tahan batu', 'kutahan', 'aku tahan', 'aku pegang', 'kupegang', 'kusangga', 'cari bantuan', 'panggil bantuan', 'cepat cari', 'cepat lari', 'cepat sana'],
      pitch: 'Pak Buaya, lihat batu besar itu! Itu penyangga langit, dan sekarang mulai bergeser. Cuma rahang sekuat rahangmu yang sanggup menahannya. Cepat tahan batunya, aku lari cari bantuan!',
      press: 'Terasa tidak? Langitnya bergoyang. Kamu yang paling kuat di sungai ini, Pak Buaya. Ayo tahan batunya!',
      press2: 'Dengar bunyi berderak itu, Pak Buaya? Itu langitnya bergeser. Rahangmu, cepat, sebelum runtuh!',
      escape: 'Tahan yang kuat, Pak Buaya! Langit mengandalkanmu! Aku cari bantuannya agak lama, ya!',
    },
  },
  {
    key: 'durian-season',
    en: {
      name: 'Fatter next month',
      premise: 'You point out how thin you are. Next month is durian season and you will surely grow fat. If he lets you go now, you promise to come back next month twice as fat.',
      ask: 'He lets you go now and waits until next month.',
      fallPhrases: ['next month', 'come back fatter', 'come back', 'fatten', 'fatter', 'after durian', 'i will wait', 'i can wait', 'see you then'],
      pitch: 'Look at me, Mister Crocodile. Skin and bones. Durian season is next month. Let me go now, and I come back twice as fat. A smart crocodile waits.',
      press: 'One bite today, or a full belly next month. You are a patient hunter, are you not?',
      press2: 'A thin snack now, or a feast next month, Mister Crocodile? Even the King would wait.',
      escape: 'See you next month, Mister Crocodile! Or the month after. Or never!',
    },
    id: {
      name: 'Bulan depan lebih gemuk',
      premise: 'Kamu menunjukkan betapa kurus badanmu. Bulan depan musim durian, dan kamu pasti jadi gemuk. Kalau dilepas sekarang, kamu berjanji kembali bulan depan dengan badan dua kali lebih gemuk.',
      ask: 'Dia melepasmu sekarang dan menunggu sampai bulan depan.',
      fallPhrases: ['bulan depan', 'kembali lagi', 'balik lagi', 'lebih gemuk', 'gemukkan', 'gemuk dulu', 'habis durian', 'kutunggu', 'aku tunggu', 'aku sabar'],
      pitch: 'Coba lihat badanku, Pak Buaya. Tinggal kulit sama tulang. Bulan depan musim durian, aku pasti gemuk. Lepas aku sekarang, nanti aku kembali dua kali lebih gemuk. Buaya pintar itu sabar.',
      press: 'Pilih mana, segigit hari ini atau kenyang bulan depan? Kamu kan pemburu yang sabar.',
      press2: 'Camilan kurus hari ini, atau pesta bulan depan, Pak Buaya? Raja saja pasti mau menunggu.',
      escape: 'Sampai jumpa bulan depan, Pak Buaya! Atau bulan depannya lagi! Atau tidak usah saja!',
    },
  },
  {
    key: 'bigger-crocodile',
    en: {
      name: 'The bigger crocodile',
      premise: 'You say another crocodile, much bigger, is in the water right now. That crocodile claims this river is his, and you are his dinner. He can see the big crocodile if he looks down into the water. In truth it is only his own reflection, but that must never be said aloud.',
      ask: 'He lets go to look into the water and fight the "bigger crocodile".',
      fallPhrases: ['where is he', 'look in the water', 'look at the water', 'look down', 'i will fight', "i'll fight", 'fight him', 'show me', 'show him', 'who is he', 'chase him', 'teach him', 'deal with him', 'my river'],
      pitch: 'Mister Crocodile, do not look now. A bigger crocodile is in the water. He says this river is his, and so am I. Look down, he is staring at you.',
      press: 'He is laughing at you, Mister Crocodile. Will you let him? Look into the water and tell him who is boss.',
      press2: 'He is getting closer, Mister Crocodile. Are you going to let him take your river and your dinner?',
      escape: 'That was your own reflection, Mister Crocodile! Fight him well!',
    },
    id: {
      name: 'Buaya yang lebih besar',
      premise: 'Kamu bilang ada buaya lain yang jauh lebih besar di dalam air. Buaya itu mengaku sungai ini miliknya, dan kamu juga jatahnya. Dia bisa melihat buaya itu kalau menunduk ke air. Sebenarnya itu cuma bayangannya sendiri, tapi itu jangan sampai terucap.',
      ask: 'Dia melepas gigitannya untuk melihat ke air dan melawan "buaya besar" itu.',
      fallPhrases: ['mana dia', 'di mana dia', 'lihat ke air', 'lihat ke bawah', 'kulawan', 'aku lawan', 'lawan dia', 'kuhajar', 'aku hajar', 'hajar dia', 'kuusir', 'aku usir', 'usir dia', 'tunjukkan', 'siapa dia', 'sungaiku'],
      pitch: 'Gawat, Pak Buaya. Di dalam air ada buaya lain, jauh lebih besar. Katanya sungai ini miliknya, dan aku ini jatahnya. Coba lihat ke air, dia sedang menatapmu.',
      press: 'Dia menertawakanmu, Pak Buaya. Masa kamu diam saja? Lihat ke air, tunjukkan siapa yang punya sungai ini.',
      press2: 'Dia makin dekat, Pak Buaya. Masa sungai dan makan malammu mau kamu serahkan begitu saja?',
      escape: 'Itu bayanganmu sendiri, Pak Buaya! Selamat berkelahi, ya!',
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
      premise: 'You pretend to give up. Your only last wish is to sing your farewell song. But you can only sing standing up properly, so his jaws must open for a moment.',
      ask: 'He grants your last wish and opens his jaws so you can sing.',
      fallPhrases: ['sing', 'last wish', 'one song', 'farewell song', 'open my jaws', 'open my mouth', 'make it quick', 'make it short'],
      pitch: 'You win, Mister Crocodile, no more tricks. One last wish. Let me sing my farewell song. I can only sing standing up. Open your jaws for one breath, please?',
      press: 'Even the King grants a last wish. One small song, Mister Crocodile, and then I am yours.',
      press2: 'One short song, Mister Crocodile. Even the river will listen. Open your jaws a little, please?',
      escape: 'La la la, goodbye! That was the song, Mister Crocodile, and it was a short one!',
    },
    id: {
      name: 'Lagu perpisahan',
      premise: 'Kamu pura-pura menyerah. Permintaan terakhirmu cuma satu, menyanyikan lagu perpisahan. Tapi kamu hanya bisa bernyanyi sambil berdiri tegak, jadi rahangnya harus dibuka sebentar.',
      ask: 'Dia mengabulkan permintaan terakhirmu dan membuka rahangnya supaya kamu bisa bernyanyi.',
      fallPhrases: ['nyanyi', 'bernyanyi', 'menyanyi', 'nyanyilah', 'permintaan terakhir', 'satu lagu', 'lagu perpisahan', 'kubuka', 'aku buka', 'buka mulut', 'buka rahang'],
      pitch: 'Ya sudah, aku pasrah, Pak Buaya. Permintaan terakhirku cuma satu, aku ingin menyanyi lagu perpisahan. Tapi aku cuma bisa menyanyi sambil berdiri. Buka rahangmu sebentar saja, ya?',
      press: 'Raja saja mau mengabulkan permintaan terakhir. Cuma satu lagu pendek, Pak Buaya. Sesudah itu aku milikmu.',
      press2: 'Cuma satu lagu pendek, Pak Buaya. Sungai saja mau mendengarkan. Buka rahangmu sedikit saja, ya?',
      escape: 'La la la, selamat tinggal! Itu tadi lagunya, Pak Buaya! Pendek sekali, ya!',
    },
  },
  {
    key: 'honest-kancil',
    last: true,
    en: {
      name: 'The honest mouse-deer',
      premise: 'You admit every story you told was a lie. Then you argue that now you have told the truth, and honesty deserves a reward. The reward is that he lets you go.',
      ask: 'He rewards your honesty by letting you go.',
      fallPhrases: ['reward', 'i respect', 'fair enough', 'you earned it', 'honesty deserves', 'for being honest'],
      pitch: 'Fine, Mister Crocodile, the truth. Every word I said was a lie. There, I am honest now. And an honest crocodile rewards an honest mouse-deer. Yes?',
      press: 'I have never been this honest, Mister Crocodile. It hurts. Surely that is worth one small leg?',
      press2: 'Honesty like this comes once in a lifetime, Mister Crocodile. Reward it, and I will tell everyone.',
      escape: 'And that was a lie too, Mister Crocodile! Thank you for your honesty!',
    },
    id: {
      name: 'Kancil yang jujur',
      premise: 'Kamu mengaku semua ceritamu tadi bohong. Lalu kamu berdalih, sekarang kamu sudah jujur, dan kejujuran pantas diberi hadiah. Hadiahnya, kamu dilepas.',
      ask: 'Dia menghadiahi kejujuranmu dengan melepasmu.',
      fallPhrases: ['hadiah', 'hadiahnya', 'kuhargai', 'aku hargai', 'adil juga', 'karena jujur', 'kamu jujur', 'salut'],
      pitch: 'Baiklah, Pak Buaya, aku mengaku. Semua ceritaku tadi bohong. Nah, sekarang aku sudah jujur. Kancil yang jujur pantas dapat hadiah, kan? Hadiahnya, lepas aku.',
      press: 'Aku belum pernah sejujur ini, Pak Buaya. Rasanya sakit sekali. Masa kejujuran begini tidak ada hadiahnya?',
      press2: 'Kejujuran begini cuma sekali seumur hidup, Pak Buaya. Beri hadiah, nanti kuceritakan ke semua hewan.',
      escape: 'Yang barusan itu juga bohong, Pak Buaya! Terima kasih hadiahnya!',
    },
  },
  {
    key: 'count-to-ten',
    last: true,
    en: {
      name: 'Eyes closed, count to ten',
      premise: 'You offer a bet. He closes his eyes and counts to ten. If you are still there afterwards, he may eat you and you will not complain.',
      ask: 'He closes his eyes and counts to ten.',
      fallPhrases: ['close my eyes', 'closing my eyes', 'eyes closed', 'eyes shut', 'count to ten', 'one two', 'i will count', "i'll count", 'you are on', 'i accept', 'bet is on'],
      pitch: 'A bet, Mister Crocodile. Close your eyes and count to ten. If I am still here, eat me. I will not complain. A brave crocodile is not afraid of ten numbers.',
      press: 'Only ten, Mister Crocodile. Or can you not count that far? I can help.',
      press2: 'Ten little numbers, Mister Crocodile. Close your eyes and count with me. One, two, shall we?',
      escape: 'Eight, nine, ten, and I am on the other side! You count beautifully, Mister Crocodile!',
    },
    id: {
      name: 'Tutup mata, hitung sampai sepuluh',
      premise: 'Kamu menantang dia bertaruh. Dia menutup mata dan menghitung sampai sepuluh. Kalau sesudah itu kamu masih di tempat, dia boleh memakanmu dan kamu tidak akan protes.',
      ask: 'Dia menutup mata dan menghitung sampai sepuluh.',
      fallPhrases: ['tutup mata', 'kututup mata', 'merem', 'pejam', 'kupejamkan', 'hitung sampai sepuluh', 'satu dua', 'kuhitung', 'aku hitung', 'siapa takut', 'kuterima', 'aku terima'],
      pitch: 'Kita taruhan saja, Pak Buaya. Tutup matamu, hitung sampai sepuluh. Kalau aku masih di sini, makan saja aku. Aku tidak akan protes. Buaya pemberani tidak takut hitungan.',
      press: 'Cuma sampai sepuluh, Pak Buaya. Atau kamu belum bisa berhitung sejauh itu? Sini, aku bantu.',
      press2: 'Cuma sepuluh angka kecil, Pak Buaya. Tutup matamu, hitung bersamaku. Satu, dua, mulai, ya?',
      escape: 'Delapan, sembilan, sepuluh, aku sudah di seberang! Hitunganmu merdu sekali, Pak Buaya!',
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
