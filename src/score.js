// What the call page shows between calls: how the last one ended and which of the eleven stories this browser has
// heard. Stories he has not heard stay nameless, so the page never gives one away.
import { TRICKS, LAST_TRICKS, localize, trickById } from './tricks.js';

const names = (trick) => ({ en: localize(trick, 'en').name, id: localize(trick, 'id').name });

/** @param {object} rec a record from CallerMemory.get() */
export function scoreCard(rec) {
  const last = trickById(rec.lastTrick);
  return {
    calls: rec.calls,
    last: rec.lastEnding ? { ending: rec.lastEnding, story: last ? names(last) : null } : null,
    stories: [...TRICKS, ...LAST_TRICKS].map((t) => {
      const heard = rec.fellFor.includes(t.id) ? 'fooled' : rec.failedTricks.includes(t.id) ? 'caught' : null;
      return heard ? { id: t.id, heard, name: names(t) } : { heard };
    }),
  };
}
