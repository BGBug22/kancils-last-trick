// A second opinion before the player loses.
//
// The rules (intent.js) read keywords. That is fast and predictable, but players like to answer with a joke
// that borrows Kancil's own words: "I will fight him after dinner." To a keyword reader that sounds like
// going along, and the game would end on a misunderstanding. In two sets of such answers written on
// 23 Dec 2026, about a third of the jokes lost the game that way.
//
// So when the rules think the player gave in, and he said more than a plain "okay", the language model is
// asked one yes-or-no question. It has a veto and nothing else: "he did not mean it" keeps the story going.
// It can never end a call, and if it is late, silent or unclear, the rules stand as they were.

import { analyzeIntent } from './intent.js';

const count = (s) => String(s).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** True when the rules say "he gave in", but not in so many words. */
export function isDoubtful(text, trick, lang) {
  const { intent, events } = analyzeIntent(text, trick, lang);
  if (intent !== 'fall') return false;
  const n = count(text);
  if (n < 4) return false;                                              // "Okay, fine."
  if (events.some((e) => e.why === 'release') && n <= 7) return false;  // "Okay, I'm letting you go."
  return true;
}

const SYSTEM = `You are the referee of a phone game based on an Indonesian folktale. The player is a hungry crocodile who holds Kancil, a little mouse-deer, by the leg. Kancil tells him a story to make him do something. You read the crocodile's answer and decide one thing: is he really going along with it, right now?

YES means he does it, starts doing it, or clearly agrees to do it. It is also YES if he sends Kancil off, for example to run, to hurry, to fetch help or to find something, because Kancil can only go when his leg is free. It is still YES if he does it first and wants to eat Kancil afterwards.
NO means he refuses, threatens, jokes, mocks, doubts or asks, or would do it only after eating Kancil.

Players like to answer with a joke that borrows Kancil's own words. A joke or a threat is NO, even if it sounds like agreement.

Answer with one word: YES or NO.`;

const quote = (s, max) => String(s ?? '').replace(/["“”]/g, "'").replace(/\s+/g, ' ').trim().slice(0, max);

/** The notes in tricks.js are written to Kancil. The referee is somebody else, so "you" becomes "Kancil". */
const about = (note) => String(note).replace(/\b[Yy]our\b/g, "Kancil's").replace(/\b[Yy]ou\b/g, 'Kancil');

export function refereeMessages({ trick, text, lastLine }) {
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Kancil's story: ${about(trick.premise)}\nWhat Kancil wants to happen: ${about(trick.ask)}\nKancil just said: "${quote(lastLine, 300)}"\nThe crocodile answers: "${quote(text, 300)}"\nIs he really going along with it now? YES or NO.` },
  ];
}

/**
 * @returns {Promise<{meant:boolean|null, model?:string, reason?:string}>}
 *          meant=false: he did not mean it. null: no usable answer, so the rules stand.
 */
export async function secondOpinion({ llm, trick, text, lastLine, signal, budgetMs = 1200, info = {} }) {
  const both = new AbortController();
  const onAbort = () => both.abort(signal.reason);
  if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => both.abort(new Error(`no answer within ${budgetMs} ms`)), budgetMs);
  let out = '';
  try {
    for await (const chunk of llm.stream({ messages: refereeMessages({ trick, text, lastLine }), signal: both.signal, info, purpose: 'referee', temperature: 0 })) {
      out += chunk;
      if (/\b(?:yes|no)\b\W/i.test(out) || out.length > 40) break;
    }
  } catch (e) {
    return { meant: null, model: info.model, reason: String(e?.message ?? e).replace(/\borg_[A-Za-z0-9]+/g, 'org_[redacted]').slice(0, 120) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  if (both.signal.aborted) return { meant: null, model: info.model, reason: String(both.signal.reason?.message ?? 'stopped') };
  const word = /^\W*(yes|no)\b/i.exec(out)?.[1]?.toLowerCase();
  if (!word) return { meant: null, model: info.model, reason: out ? 'unclear answer' : 'empty answer' };
  return { meant: word === 'yes', model: info.model };
}
