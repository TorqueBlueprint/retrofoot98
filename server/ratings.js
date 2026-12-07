'use strict';
// V16: match ratings (6.4 at kick-off, 1–10) built from the engine's ball actions and the match events.
// Stored as m.rt = { playerId: rating × 10 } so the live screens (squad bar, player list) can show them.
const BASE = 64;
const PASSES = new Set(['pass', 'long', 'through', 'cross', 'throw']);

// working state kept off the saved/sent match object
function hidden(m, k, v) {
  if (!Object.prototype.hasOwnProperty.call(m, k)) Object.defineProperty(m, k, { value: v, writable: true, enumerable: false, configurable: true });
  return m[k];
}
function bump(m, id, d) {
  if (!id) return;
  const rt = (m.rt ||= {});
  const raw = hidden(m, 'rtRaw', {});
  raw[id] = (raw[id] ?? rt[id] ?? BASE) + d;
  rt[id] = Math.round(Math.max(10, Math.min(100, raw[id])));
}

/** Ball actions of one tick. roster = engine.roster(e) (index → player). */
function feed(m, acts, roster) {
  if (!acts.length) return;
  const st = hidden(m, 'rtState', { pass: null });
  for (const a of acts) {
    const kind = a[2], r = roster[a[3]], out = a[12] || '';
    if (!r) continue;
    const id = r.id, s = a[4];
    // the previous pass is judged by who touches the ball next
    if (st.pass && (kind === 'ctrl' || kind === 'int' || kind === 'shot' || kind === 'header' || kind === 'volley' || PASSES.has(kind))) {
      const p = st.pass;
      if (s === p.s && id !== p.id) bump(m, p.id, p.kind === 'through' || p.kind === 'cross' ? 0.9 : p.kind === 'long' ? 0.4 : 0.15);
      else if (s !== p.s) bump(m, p.id, p.kind === 'cross' || p.kind === 'through' ? -0.25 : -0.5);
      st.pass = null;
    }
    if (PASSES.has(kind)) { st.pass = { id, s, kind }; continue; }
    switch (kind) {
      case 'int': bump(m, id, out === 'gk' ? 0.3 : 0.6); break;
      case 'tackle': bump(m, id, out === 'won' ? 1.0 : out.startsWith('won') ? 0.6 : out === 'foul' ? -0.6 : -0.4); break;
      case 'dribble': bump(m, id, 0.5); break;
      case 'block': bump(m, id, 1.0); break;
      case 'clear': case 'header': if (out === 'clear') bump(m, id, 0.3); break;
      case 'save': bump(m, id, out.startsWith('claim') ? 0.4 : 2.5); break;
      case 'shot': case 'volley': bump(m, id, out === 'saved' ? 0.4 : out === 'off' ? -0.2 : 0); break;
    }
  }
}

/** Match events (goals, cards, …). players = list with id/pos/side for both teams. */
function onEvent(m, ev, roster) {
  if (ev.type === 'goal') {
    if (ev.scorerId) bump(m, ev.scorerId, 10);
    if (ev.assistId) bump(m, ev.assistId, 5);
    // conceding hurts the keeper and the back line of the other side
    const conceding = ev.side === 'home' ? 1 : 0;
    for (const r of roster) if (r.s === conceding && !r.off && (r.pos === 'G' || r.pos === 'D')) bump(m, r.id, r.pos === 'G' ? -3 : -1);
  } else if (ev.type === 'card') bump(m, ev.playerId, -3);
  else if (ev.type === 'red') bump(m, ev.playerId, -15);
  else if (ev.type === 'penalty-miss') bump(m, ev.playerId, -6);
}

module.exports = { feed, onEvent, BASE };
