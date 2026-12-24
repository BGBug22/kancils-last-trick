# Kancil's Last Trick

A voice-first NPC for [Twilio Conversation Relay](https://www.twilio.com/docs/voice/conversationrelay).

[![Watch the demo: a live call, uncut](https://img.youtube.com/vi/cWBPGgMUZj0/maxresdefault.jpg)](https://youtu.be/cWBPGgMUZj0)

**[Watch the demo (2:56)](https://youtu.be/cWBPGgMUZj0)**: one live call from the first second to the last word, two free questions
from another call, and a second call in which he remembers the caller.

You are **Mister Crocodile** (Pak Buaya in Indonesian), the crocodile. You have just caught **Kancil**, the mouse-deer trickster of
Indonesian folklore, by the leg. He has a few minutes and a handful of tricks to talk his way out of
your jaws. Fall for one and he escapes. Refuse them all and you win. Call again and he remembers how it ended:
"You again, Mister Crocodile! Did you ever find that ginger?" He will not try the tricks that already failed on you.

**Status: live and callable in the browser.** The brain runs on a small Node server; a browser
test page (Twilio Voice JavaScript SDK) places a real Conversation Relay call to it. Tested end
to end by voice in Indonesian and in English. Judges use that browser call page (Twilio Voice JavaScript SDK over WebRTC);
there is no PSTN phone number. See [Honest limits](#honest-limits).

## Features

- **Bilingual, per call.** Indonesian (`id-ID`) or English (`en-US`), chosen on the call page before
  dialing. English is the page default. Kancil keeps the same ElevenLabs voice, "Kira", in both.
  Speech recognition is Deepgram via Conversation Relay: Flux for English, `nova-3-general` for Indonesian.
- **Two-beat opening.** Kancil first plays the caught scene and waits for the crocodile to
  speak; only then does the first trick begin. No instant sales pitch.
- **Answer first.** He answers what you just said before he goes on. Short common lines ("No!", "Why?",
  "You are lying!") get an answer written in advance, without a wait. For a free question the language model writes one
  short sentence on the spot. The story line after it is authored and spoken word for word. A slow or exhausted
  model costs a quip, never the story and never a silence.
- **A lost speech provider does not end the call.** Every call names a backup for speech-to-text and for the voice
  (`<Failover>` in the TwiML). If Twilio switches while it is your turn, Kancil asks you to say it again. If the line
  breaks all the same, the page says so and does not claim that you hung up, and Kancil does not hold it against you.
- **Joking is not losing.** "I will fight him after dinner" borrows Kancil's words without giving in.
  When the rules think you gave in but you did not say so plainly, the model is asked for a second
  opinion. It has a veto and nothing else: it can save the player, never make him lose.
- **Barge-in.** `interruptible="any"`: talk over him and he panics and changes tactic. Twilio stops him when it has
  understood a word; the call page hears you sooner and turns his voice down at once. If you cut in with a word
  or two, he listens for a second whether more is coming, so "No, ... I will eat you!" gets one answer
  and not two. Speech-to-text can take 1.7 seconds to report that rest. The call page hears it at once and tells the
  server to keep listening (`POST /speaking`). A story you talked over before hearing it does not count: he starts it again ("Eh, eh, let me finish!").
- **Lost words are part of the joke.** If Twilio reports that you spoke but no words arrive, Kancil does not wait in
  silence: "Pardon? You are talking with your mouth full, Mister Crocodile. Say that again?" The story waits too.
- **Deterministic rules, LLM voice.** A small game engine decides fall/resist/neutral from
  the caller's words; the LLM only performs. Every sentence it writes is checked by code before it is
  spoken (`src/gate.js`). Groq models fall back per model on
  HTTP 429 (`openai/gpt-oss-20b` → `openai/gpt-oss-120b` → `qwen/qwen3.8-27b`), and scripted
  lines keep the call alive if every model fails.
- **Memory.** Returning callers are remembered by hashed identity. He opens with the story you fell
  for, the song you never let him sing, or the call you hung up on, and does not repeat failed tricks.
- **You see whose turn it is.** The call page draws the scene and follows the call. Twilio's speaker events, partial
  transcripts and interruptions travel through our server to the page, one word per change (`src/turns.js`): Kancil
  talks, your turn, he pricks up his ears while you talk, he thinks, he is startled when you cut him off. The loudness
  of both voices moves the two mouths, and the river ripples with all that the microphone hears. When the connection is weak, the page says so. After the call it shows who won and which of his eleven stories you have
  heard. The ones you have not heard stay a question mark.
- **Guarded call page.** The browser call page sits behind a secret path token, TwiML
  requests are signature-checked, and calls are capped (3 concurrent, 5 minutes,
  by default 6 per caller per hour, 20 per hour and 25 per day across all callers, kill switch;
  refused callers hear a spoken busy/limit message in their chosen language).

## Architecture

```mermaid
flowchart LR
  A[Caller: browser Voice SDK<br/>or phone] -->|WebRTC / PSTN| B[Twilio Voice]
  B -->|POST /twiml<br/>signature checked| C[Node server]
  C -->|ConversationRelay TwiML<br/>lang + voice per call| B
  B <-->|WebSocket: setup / prompt / interrupt| D[Session]
  D --> E[Game engine<br/>deterministic rules]
  D --> F[Persona + director notes<br/>id / en]
  F --> G[Groq LLM<br/>one short answer to a free question]
  G --> I[Gate<br/>checks every sentence]
  I --> D
  G -.->|veto only| E
  E --> H[Caller memory<br/>hashed identity]
  D -->|one buffered text token| B
  B -->|ElevenLabs TTS| A
  D -.->|whose turn it is<br/>server-sent events| A
```

A reply is `[one answer] + [authored story line]`. A bare "No.", "Hello.", "Why?" or "You are lying."
gets an authored answer at once, without asking the model. A real question, or anything of four words or more (six in
Indonesian), goes to the model. Its answer has a budget of 1.5 seconds and must pass the gate; otherwise an authored
answer takes its place.

Replies are buffered and sent as a single text token: sentence-by-sentence tokens made the
synthesized voice drop words mid-reply in live testing.

## What is in here

| Part | File | Notes |
| --- | --- | --- |
| Conversation Relay WebSocket server | `src/server.js`, `src/session.js`, `src/protocol.js` | Message shapes follow the Twilio docs exactly (see below). |
| Deterministic game engine | `src/game.js`, `src/tricks.js`, `src/intent.js` | No LLM involved in the rules. Same input, same story. |
| Caller memory | `src/memory.js` | JSON file. Phone numbers are stored as HMAC-SHA256 hashes with a local secret salt, never in plain text. |
| LLM adapter (Groq, OpenAI-compatible) | `src/llm/groq.js`, `src/llm/credential.js` | Streaming. The key is never in a file, argument or log. |
| Mock LLM | `src/llm/mock.js` | Speaks the scripted lines. Used by the tests, needs no network. |
| Persona and prompts | `src/persona.js` | English and Indonesian. Openings that recall the last call. |
| Improvised answer + authored story | `src/reaction.js` | How a reply is made: what the model may write, in each language, and what it may not. |
| Gate | `src/gate.js` | Drops sentences that are cut off, give the trick away, name the wrong winner, echo the caller or leave the role. |
| Second opinion | `src/referee.js` | One yes-or-no question before a player loses over a joke. Veto only. |
| Call page | `public/uji.html`, `src/score.js`, `src/turns.js` | One file: drawings, texts in two languages, the call itself. Works without the score and without the turn feed. |
| Door page | `docs/index.html` | The judges come in here (GitHub Pages). It waits until the game server is awake, then opens the call page. |
| Call notes | `src/notes.js` | What was heard and answered, for the owner only. In memory unless `KEEP_NOTES_DAYS` is set. |
| Build fingerprint | `src/build.js` | `GET /health` shows which code is running; compare it with `npm run build-id`. |
| Speech clean-up | `src/speech.js` | Strips markdown, emoji and stage directions, splits the stream into sentences. |
| Text simulator (fake Twilio) | `sim/simulator.js`, `sim/scripts/*.json` | Sends `setup`, `prompt`, `interrupt`, `dtmf` like Conversation Relay would. |
| Tests | `test/*.test.js` | `node:test`, no network. |
| Labelled utterances | `corpus/` | Intent corpora and the frozen old classifier used for before/after numbers. |

Runtime dependencies are [`ws`](https://github.com/websockets/ws) and
[`@twilio/voice-sdk`](https://www.npmjs.com/package/@twilio/voice-sdk) (served to the browser
call page). The drawings are our own. The page loads two fonts from Google Fonts, Bagel Fat One and Andika, both under
the SIL Open Font License.

## How the game works

- A call has at most **4 rounds**: 3 ordinary tricks and 1 desperate "last trick", and a **3 minute** time limit.
- Each caller turn is classified by a small keyword classifier as *fall*, *resist* or *neutral*
  (keypad: `1` = go along, `2` = refuse). A refusal always wins over a stray "okay".
  Choice B (22 Dec 2026): the player only *falls* by actually going along with or agreeing
  to the trick. Asking a question is *neutral* — Kancil answers and pitches again, so
  asking never loses the game. Threatening, refusing or mocking is *resist*.
- *Neutral* answers make Kancil press the same trick, up to 2 times (the second press pushes harder), then he gives up on it.
- A silent caller is not an answer: an empty transcript, or about 25 seconds of dead air, makes Kancil check
  the crocodile is still there and repeat his plea, at most twice in a row, without advancing the story.
  Words that got lost on the line do not count either: he asks for them again, at most three times in a call.
- Kancil has a **confidence** score that sets his mood: `smug`, `nervous` or `panicked`.
  Interrupting him (barge-in) costs him 25 points. Interrupt the same trick twice and he drops it.
- Endings: `kancil_escaped`, `crocodile_wins`, `time_up` (plus `hung_up` in memory). A call that Twilio itself lost
  (`line_broke` in the call notes) is not remembered at all.
- Memory per caller: number of calls, wins and losses, tricks that failed, tricks that worked.
  A trick that failed on a caller is not used on that caller again unless the whole repertoire is exhausted.
  Kancil starts less confident against a caller who has beaten him before.

The LLM only *performs* the beat the engine decided. If the LLM is slow, empty or down,
an authored line is spoken instead, so the call never goes silent. The one thing it may do to the
story is to keep it going: see "Joking is not losing" above.

## Two languages

Every call runs in English (`en`) or Indonesian (`id`). Persona, tricks and all scripted lines exist in both.

1. `customParameters.lang` (or `language`) in the `setup` message decides, for example `id`, `id-ID`, `en-US`.
2. Without it, the server guesses **once** from the first thing the caller says (marker words first,
   then the `lang` field of the `prompt` message), and stays in that language.

## Run it

Requires Node.js 22 or newer.

```sh
npm install
npm test                 # all tests, mock LLM, no network

npm run start:mock       # server on ws://127.0.0.1:8080/ws with the scripted mock LLM
npm run sim              # in another terminal: type as the crocodile
                         #   /i  interrupt Kancil    /d 1  press a key    /q  hang up
npm run sim -- --lang id --script sim/scripts/fall-id.json
```

With the real LLM:

```sh
npm start                                   # Groq, model openai/gpt-oss-20b
GROQ_MODEL=qwen/qwen3.8-27b npm start       # another model
node scripts/transcript.js sim/scripts/resist-en.json en    # one scripted call, transcript + timings
node scripts/reactions.js                                   # how the model answers 24 typical callers
node scripts/reactions.js 8000 99 id                        # the same for 16 Indonesian ones
node scripts/second-opinion.js                              # jokes and real surrenders, with and without the referee
node scripts/measure-groq.js openai/gpt-oss-20b 5 '{"reasoning_effort":"low","max_tokens":400}' en
```

Environment: `PORT` (8080), `HOST` (127.0.0.1), `DATA_DIR` (`./data`), `DEFAULT_LANG` (`id`),
`LLM_MODE=mock`, `GROQ_MODEL`, `GROQ_API_KEY`. The guarded live deployment additionally uses
`REQUIRE_GUARDS`, `PAGE_TOKEN` (judge page link), `WS_TOKEN` (Twilio relay socket only),
`DEBUG_TOKEN` (owner-only transcript; unset = transcript address answers 404),
`LOG_TRANSCRIPTS` (`1` = caller speech in the server log; off by default), `PUBLIC_BASE_URL`, `TWILIO_AUTH_TOKEN`, `TWILIO_ACCOUNT_SID`,
`TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, `TWILIO_TWIML_APP_SID`, and optionally
`TWILIO_VOICE_ID`, `TWILIO_VOICE_ID_EN` (another voice for English), `STT_EN` (how the end of an
English turn is found: `flux`, which is also what you get when it is unset, or `default`; both, comma-separated,
take turns from call to call),
`SPEECH_BACKUP` (`off` = no backup speech providers), `REPLY_STYLE_EN` and `REPLY_STYLE_ID` (`free` = replies written
entirely by the model), `REACTION_BUDGET_MS` (default 1500), `SECOND_OPINION_EN` (`0` = off), `KEEP_NOTES_DAYS` (keep the call notes in `DATA_DIR` for so
many days; unset = memory only, and a kept file is deleted at the next start), `CALL_LANG`, `MAX_CALL_MS`, `MAX_CALLS_PER_HOUR` (per caller, default 6),
`MAX_GLOBAL_CALLS_PER_HOUR` (all callers together, default 20),
`MAX_CONCURRENT_CALLS` (default 3), `MAX_CALLS_PER_DAY` (all callers, rolling 24h,
default 25), `KILL_SWITCH`. An empty, non-numeric or negative limit value falls
back to its default with a logged warning (an explicit `0` stays 0). The 24h
call-start history is kept as timestamps only in `DATA_DIR/daily-starts.json`,
so restarting the server does not reset the daily cap. With `REQUIRE_GUARDS=1` the
server refuses to start if `PAGE_TOKEN` is empty or any two of
`PAGE_TOKEN`/`WS_TOKEN`/`DEBUG_TOKEN` share a value.
See `.env.example` for names only; never commit real values. The mock and simulator path above
needs no Twilio or Groq account.

### The Groq key

`src/llm/credential.js` asks the local credential broker for a short-lived stand-in token on each
request, so the real key never enters this process. On another machine it falls back to the
`GROQ_API_KEY` environment variable. Nothing in this repository contains a key, and
`test/secrets.test.js` fails the test run if one ever appears.

## Protocol notes

Taken from <https://www.twilio.com/docs/voice/conversationrelay/websocket-messages> (page dated 2026-11-18).

- Handled inbound: `setup`, `prompt` (only acted on when `last` is true), `interrupt`
  (`utteranceUntilInterrupt`, `durationUntilInterruptMs`), `dtmf`, `error`, and of `info` the speaker events and
  `configUpdated` (which speech providers the call uses). Any other `info` is accepted and ignored.
- Sent outbound: `text` (`token`, `last`, optional `lang`, and `interruptible: false` on the line that ends a story) and `end`
  (`handoffData` as a JSON string). Nothing else.
- Each reply is buffered and sent as one `text` message with `last: true` (see Architecture).
- `test/protocol.test.js` checks the parser against the sample payloads in the docs and checks that
  outbound messages carry no undocumented fields.

## Measured so far

Latency numbers are from this development machine on 2026-12-12, text only, Groq free tier.
Test and intent numbers below were re-run 2026-12-22.

- `npm test`: 290 tests, 290 pass, 0 fail (2026-12-25, from a clean clone; mock LLM, no network,
  no Groq key needed). `corpus/` and the transcripts named below are tracked in the repo.
- Caller-intent classifier (`node scripts/intent-accuracy.js`, re-run 2026-12-22 after the
  choice-B fix). "Before" is the first keyword classifier,
  kept frozen in `corpus/`. Wrong decisions are the misses that would wrongly end or advance the story.
  - Development corpus (written alongside the rules): Indonesian 46/74 → 74/74, English 34/50 → 50/50.
  - Two corpora written by workers who never saw the code, scored once before any fix against them:
    Indonesian 36/60 → 47/60 and 43/60 → 55/60; English 26/40 → 34/40 and 29/40 → 30/40.
    Wrong decisions on those first scorings: Indonesian 31 → 9, English 15 → 4.
  - After fixing against them too (so no longer independent), re-scored 2026-12-22:
    Indonesian 117/120 (58/60 + 59/60), English 80/80 (40/40 + 40/40).
  - Choice-B set written before the fix (55 English + 55 Indonesian, all 11 tricks):
    before English 45/55, Indonesian 45/55; after 55/55 in both languages,
    0 wrongly-ended games and 0 missed compliance (2026-12-22).
  - Honest remainder: jokes. On an external set of harder answers the rules wrongly ended the game on
    8 of 54 (22 Dec 2026). On two new sets of jokes that borrow Kancil's words (`corpus/witty.json`,
    English, 23 Dec 2026) it was 20 of 52. New rules for joking threats brought that to 10 of 52, but
    all of the gain is in the first set, and set two, written after the rules, stayed at 9 of 25. Keywords
    do not get much further than this, which is why the second opinion exists. In its first Groq run
    (`openai/gpt-oss-20b`, 23 Dec 2026) it left 0 of those 52, but it also did not believe 3 of 22 real
    surrenders. Its instructions were reworded after that and a third set was added to check them on
    sentences they were not written for. Second run, all 65 English jokes and 35 surrenders: jokes that end
    the game 13 with the rules alone, 0 with the referee; surrenders that count 33 in both cases. The small
    model ran out of its daily quota on the way, so 26 of the 45 questions were answered by
    `openai/gpt-oss-120b`, among them all of the third set.
  - All utterances are model-written text, not real callers and not real speech-to-text output.
- New transcripts with the real LLM: `transcripts/groq-fall-id-v2.txt` (Kancil escapes),
  `transcripts/groq-resist-id-v2.txt` and `transcripts/groq-resist-en-v3.txt` (the crocodile wins; in the English
  one every reply names Pak Buaya once and the panicked replies stay complete sentences with a clear ask).
  `transcripts/groq-resist-id-v3.txt` shows Groq answering HTTP 429 mid-call and the scripted lines taking over.
- Groq `openai/gpt-oss-20b` with `reasoning_effort: low`, `max_tokens: 400`, 16 streamed replies
  (7 stand-alone opening lines, 9 inside two scripted calls): time to first token
  **min 697 ms, median 812 ms, mean 859 ms, max 1098 ms**; full reply min 778 ms, median 893 ms, max 1173 ms.
  Raw data: `transcripts/latency-gpt-oss-20b.jsonl`, `transcripts/groq-resist-en.txt`, `transcripts/groq-fall-id.txt`.
- With default settings `openai/gpt-oss-20b` and `openai/gpt-oss-120b` returned an **empty** reply
  (one call each); they need `reasoning_effort: low`. `qwen/qwen3.8-27b` answered with defaults (one call, first token 744 ms).

## Honest limits

- **No PSTN phone number.** Judges call from the browser page (Twilio Voice JavaScript SDK
  over WebRTC into Conversation Relay); PSTN behaviour (ringing, withheld caller ID,
  carrier audio) is untested and not part of the entry.
- **The English reply style has been heard in twenty longer live calls** (23 and 24 Dec 2026, one player; he won nine, lost eight
  and hung up three times). That is enough to find gross faults, and it did (see the barge-in note above), but not to know
  how strangers play.
- **Most of what he says is written in advance.** In all English calls of those two days he answered 101 times. The
  model was asked 14 times: eight of its lines were spoken and the gate turned six down, one because Kancil would have told the
  crocodile to "hold tight". The other 87 times the player had said something short that has a written answer. Ask real
  questions and you hear more of the model: in one call three questions got three lines of its own, each
  written in about 0.3 seconds.
- **One of our calls died by itself.** Of the 28 calls in our notes (23 and 24 Dec 2026) one, an Indonesian one, was closed
  by Twilio after eleven seconds: "Deepgram connection attempt timed out after 2s". The page would have told the player
  that he had hung up. Now every call has a backup: Google's recogniser for English, Twilio's own choice for Indonesian.
  The next four live calls, two in English and two in Indonesian, ran with it and did not need it. We cannot break
  Deepgram on purpose, so we have not seen the switch itself; the tests play it with the messages that Twilio documents.
- **Indonesian calls answer more slowly.** Twilio needs longer to find out that the player has finished: Flux, which does
  that for English, does not know the language. One player, three long live calls on 24 Dec 2026, he won them all. Seconds
  between his last word and Kancil's first, answers to a barge-in left out:

  | Call | What was different | shortest | average | longest | answers |
  |---|---|---|---|---|---|
  | 12.45 WIB, 4G | the model wrote every reply | 1.4 | 2.0 | 3.1 | 6 |
  | 14.05 WIB, 4G | authored story, `speechTimeout` of one second | 2.3 | 2.9 | 3.9 | 7 |
  | 15.09 WIB, Wi-Fi | authored story, no `speechTimeout` (in use) | 1.4 | 1.7 | 2.2 | 4 |

  The second row was our own doing. We took `speechTimeout` for the longest silence that Twilio waits for, but without Flux
  it is a silence added after the last word. The wording got better on the way: when the model wrote whole replies, six of
  nine had a broken sentence. Now the story is authored, as in English, and the model only answers questions. In the last
  two calls it was asked twice, and one of its answers was spoken. Speech-to-text took a sharp "Tidak!" (no) for "Tiga."
  (three) in the first two calls, so a bare "Tiga." counts as a no.
- **His voice drops out on a weak connection.** In a call over weak Wi-Fi with another app busy on the same line
  (23 Dec 2026, 19.15 WIB) it was gone twice for about half a second, reached the phone up to 0.9 seconds later than at
  best, and his answers took 1.9 seconds on average instead of 1.3. The player could not tell whether the phone or the
  game was at fault, so the page now says it when Twilio's SDK reports a weak connection. In a live call over weak Wi-Fi
  (24 Dec 2026, 19.27 WIB) it did, shortly before the phone changed to 4G. Replies are buffered into one text token, which
  cured the stutter that was our own.
- **Speech latency.** Taken from screen recordings of live calls (23 Dec 2026, one Android phone in Indonesia): seconds
  between the caller's last word and Kancil's first.

  | End of the turn decided by | "You are lying!" | "Hello?" / "Why?" | words after a barge-in |
  |---|---|---|---|
  | Twilio's default (Deepgram nova-3) | 1.3 | 2.3 / 2.5 | 2.6 |
  | Deepgram Flux, threshold 0.8 | 1.8 | not recorded / 2.0 | 1.9 |
  | Deepgram Flux, threshold 0.5, at most one second of silence | 1.7 | 1.3 / 1.7 | 1.4 |
  | Deepgram Flux, threshold 0.5, at most 0.7 seconds of silence (in use) | not said | 1.0 / 1.2 | 1.7 |
  | Twilio Turn Detection, default settings | 3.2 | 3.3 / 3.3 | 3.5 |

  Over all answers of a call the default averaged 1.9 seconds (six answers), one second of silence 1.45 (seven answers)
  and the setting in use 1.23 (six answers). Our own part, from the moment Twilio hands over the turn to the first
  sound, took 0.2 to 0.5 seconds (median 0.25, 23 answers, `waitsMs` in the call notes). The rest is the network and the
  decision that he has finished. One call per row, so small differences mean nothing. A second call with the setting in
  use gave 1.2 to 1.6 seconds for four ordinary answers, 2.0 for one (something knocked right after the caller spoke) and
  1.5 after a barge-in; a third gave 1.1 to 1.4 for five ordinary answers and 1.5 to 1.6 after the two times he was
  talked over. That makes 1.34 seconds on average over 19 answers. Three later calls over good Wi-Fi gave 0.5 to 1.0 for
  five, 0.3 to 1.1 for four and 0.9 to 1.2 for four ordinary answers. In the two calls of the demo video it was 0.5 to 1.4
  seconds and 1.0 on average over eight answers, all of them written in advance, and in three short calls on 24 Dec, one of
  them over weak Wi-Fi, 0.6 to 1.7 and 1.1 on average over seven. Three free questions in another call,
  answered by the model, took 2.0, 1.6 and 1.6 seconds.
- **Twilio needs a word before it stops him.** He stopped talking 0.8 to 2 seconds after the caller started to cut in,
  but three times only after about 3: a short "No" over his voice had not been enough. The call page can hear the
  caller sooner, so it turns Kancil down until Twilio stops him. Two live calls showed that the SDK's loudness number is
  no good for that: one reading covers less than a thousandth of a second and all pitches alike. It noticed "No" too late
  or not at all, and took a breath and a friend's ringing phone for the caller. The page now measures how much voice there
  is between 90 and 500 Hz. In its first live call it noticed both interruptions within half a second, and hushed
  Kancil about nine times for nothing. The threshold came from screen recordings, but the browser turns the microphone
  up in a silence: in Kancil's pauses the hum of the room read up to 0.66 on a scale where the caller's words read 0.74
  to 0.80, and the threshold was 0.5. It is 0.72 now. Replayed with the levels of that call, the page notices both
  interruptions and nothing else, also when the hum is made a little louder, except for one hiss near the end. In the next
  live call (24 Dec, 01.13 WIB) it noticed both interruptions within half a second and nothing else, and in the demo video
  it shows the one interruption after 0.6 seconds. If Twilio finds no word in what the page took for a voice, it takes something louder
  to hush him from then on. Safari on iPhones does not let a page change the volume, so there he stays loud.
  Once Twilio stopped him for nothing: he was giving up (24 Dec, 15.11 WIB), it heard "Nah," in some sound, and the last
  30% of his last line was gone. The line that ends a story can no longer be interrupted. In a live call after that
  (24 Dec, 19.36 WIB) the player said "Come back!" three times over the farewell, and it came through whole.
- **The rest of a sentence after a barge-in comes late.** In four calls out of four Kancil had begun to answer the "No."
  when "I will eat you!" arrived. Mostly it was too early to be heard; once 0.2 seconds of his voice slipped out. The call page now reports that
  the caller is still talking. In the next live call he answered once, after the whole sentence, and nothing slipped out.
  In a later one the hum of the room was reported as talking too, and a plain "No!" was answered only 3.3 seconds after
  Kancil had stopped. With the new threshold our part of that wait goes from 2.95 seconds to 1.0 in a replay with the
  times of that call. In the next live call a plain "No!" was answered 1.4 seconds after he had stopped.
- **The turn display on the call page used to be a guess from loudness**, and in its first live call it was wrong:
  the phone's own echo made it claim "You cut him off" ten times too often, and it never showed "Your turn". Now it
  goes by what Twilio reports. In the next live call "Your turn" came up within half a second after each of his five
  speeches, and "You cut him off" only when the caller did. Indonesian calls have no speaker events, so there a long pause can still look like the end of his
  turn. It only changes the picture and the caption, never the call.
- **Words can get lost when both talk at once.** In a live call a "No." spoken over Kancil's last word never reached us,
  although Twilio reported that the caller had spoken, and three seconds of silence followed. Now Kancil asks again
  after 0.6 seconds. When it happened again in a later live call, "Pardon?" came 1.4 seconds after his last word. Other
  words arrive changed: "I will eat you!" over his voice was understood as "I do ... you." and as "I will help you."
  In an Indonesian call "Kamu bohong!" (you are lying) over his voice did not arrive at all. The page heard it and turned
  him down for three seconds, Twilio reported nothing, and he went on with his story. In the next call both interruptions
  arrived, and he answered 2.7 and 2.0 seconds after the last word.
  In one call a word in the caller's own turn, loud and clear in the recording, got no reaction at all: Twilio did not
  even report that he had spoken, and he said it again after five seconds. The call page hears him, so it now tells the
  server that he speaks in his own turn too, and Kancil asks after 1.8 seconds without a sign from Twilio. It happened
  again in a live call soon after (24 Dec, 01.53 WIB), and this time he asked. A cough can earn a "Pardon?" too.
- **Intent detection is keyword based** and will misread sarcasm, long sentences and unusual
  wording (see the jokes above). A refusal always wins over a stray
  "okay", and a question alone never ends the game, by design.
- **Memory is one JSON file** written synchronously. Fine for a demo, not for many simultaneous calls.
  The live host keeps it on a persistent volume: on 24 Dec 2026 Kancil still knew a caller after a redeploy.
- **The free host naps.** It puts an idle server to sleep, and its documentation warns that the request that wakes it
  may come back as a 502. That would be the first thing a judge sees. So the link for the judges leads to a static page
  that waits for `GET /health` and only then opens the call page, and a call page that was left open waits as well before
  it places a call. Both are tested here against a make-believe host that sleeps and fails. On the live host, after
  eleven idle minutes on 24 Dec 2026, the first answer took 1.8 seconds instead of 0.5 and there was no error.
  The host ends a server with SIGTERM, for a nap and for every new version, and one that dies of it counts there as
  crashed. The red "Deployment failed" next to the commits of 24 Dec means no more than that a newer run replaced them.
  Now the server closes its calls and leaves with exit code 0. For that the host has to start it with
  `node src/server.js`: npm answers the signal itself, with an error.
- **Groq free-tier limits are real.** A hundred requests a day and ten a minute per model, three models.
  The seven-turn test call `sim/scripts/live-en.json` used to cost seven requests and now costs two. When the
  quota is gone, authored answers take over and the call goes on.
- **Silence and `end` timing are partly verified.** The 25 second idle nudge, empty-transcript
  handling and the wait before sending `end` work in live browser calls, but their exact
  behaviour under every Conversation Relay edge case is not proven.
- **`lang` on text tokens** is off by default (`emitLang`). Untested against Twilio.
- **Withheld caller ID.** Which value Twilio sends in `from` for a hidden number has not been
  verified; such callers simply get no memory.

## License

MIT, see [LICENSE](LICENSE).
