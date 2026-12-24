// Whose turn it is, for the picture on the call page: what Twilio tells this server about a call, passed on to the
// browser that is making it (server-sent events). One word per change, never what anyone said.
//
// The page used to guess all of this from loudness. In a live call (23 Dec 2026, 14.22 WIB) the phone's own echo made
// it say "You cut him off" ten times too often, and "Your turn, Mister Crocodile" not once.

const WORD = {
  call_start: () => 'open', // changes nothing in the picture: the page learns that Kancil was on the line at all
  speaking: ({ who, on }) => (who === 'kancil' ? (on ? 'talk' : 'done') : on ? 'hear' : null),
  partial: () => 'hear',
  caller: () => 'think',
  interrupt: () => 'cut',
  call_end: ({ ending }) => (['hung_up', 'line_broke'].includes(ending) ? null : 'end'), // his last line is on its way: no more turns
};

export class TurnFeed {
  constructor({ max = 20, keepAliveMs = 20_000 } = {}) {
    this.max = max;
    this.keepAliveMs = keepAliveMs;
    this.lines = new Set(); // { from: "client:juri_...", res }
  }

  /** Keeps `res` open for this caller until the page lets go of it. False when there are too many already. */
  add(from, res) {
    if (this.lines.size >= this.max) return false;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    res.write(': here\n\n');
    // Proxies close a silent connection. A line that starts with a colon keeps it open and means nothing to the page.
    const timer = setInterval(() => res.write(':\n\n'), this.keepAliveMs);
    timer.unref?.();
    const line = { from, res };
    this.lines.add(line);
    res.on('close', () => { clearInterval(timer); this.lines.delete(line); });
    return true;
  }

  /** Takes every event of a call and passes on the ones that change the picture. */
  tell(from, event, data = {}) {
    const word = WORD[event]?.(data);
    if (word) for (const line of this.lines) if (line.from === from) line.res.write(`data: ${word}\n\n`);
  }

  close() { for (const { res } of this.lines) res.end(); }
}
