/* RetroFoot '98 · stadium layouts (V15)
 *
 * One layout per stadium level (1 = 6 000 places … 5 = 52 000, as in server/club.js). The same numbers drive the
 * Blender script that models each stadium and the game, which puts the seats and the fans exactly on the steps.
 *
 * Coordinates are the game's: x along the pitch (105 m), z across (68 m), y up, centre spot at 0.
 * Each stand has its own frame: x along the stand, z going back away from the pitch, front wall at z = 0.
 *   side   N (main stand, cameras, dugouts) · S (opposite) · W / E (behind the goals)
 *   off    gap between the touchline (or goal line) and the stand's front wall
 *   rows   steps; row r has its top at h0 + r·rise and starts at z = r·depth
 *   kind   'seat' (plastic seats, seated fans) or 'terrace' (standing fans, crush barriers)
 *   roof   'none' · 'small' (a short shelter) · 'cantilever' · 'full' (big roof joined around the ground)
 *   upper  a second tier above the back of the first one
 */
export const PITCH = { W: 105, H: 68 };

const S = (side, len, off, rows, rise, depth, h0, kind, roof, extra = {}) => ({ side, len, off, rows, rise, depth, h0, kind, roof, ...extra });

export const STADIUMS = {
  1: {
    name: 'Campo pelado', capacity: 6000, env: 'village', corners: false,
    stands: [S('N', 46, 4, 6, 0.5, 0.85, 1.0, 'seat', 'small'), S('S', 70, 3, 3, 0.35, 0.7, 0.45, 'terrace', 'none')],
    lights: { type: 'pole', h: 18, at: [[-33, -(PITCH.H / 2 + 3.5)], [33, -(PITCH.H / 2 + 3.5)], [-40, PITCH.H / 2 + 6.5], [0, PITCH.H / 2 + 6.5], [40, PITCH.H / 2 + 6.5], [-56, 0], [56, 0]] },
    board: null
  },
  2: {
    name: 'Estádio municipal', capacity: 12000, env: 'town', corners: false,
    stands: [S('N', 80, 5, 10, 0.55, 0.9, 1.1, 'seat', 'cantilever'), S('S', 96, 4, 7, 0.4, 0.75, 0.6, 'terrace', 'none'),
      S('W', 50, 5, 5, 0.4, 0.75, 0.6, 'terrace', 'none'), S('E', 50, 5, 5, 0.4, 0.75, 0.6, 'terrace', 'none')],
    lights: { type: 'tower', h: 30, at: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * (PITCH.W / 2 + 14), b * (PITCH.H / 2 + 14)]) },
    board: { side: 'E', h: 9, w: 10 }
  },
  3: {
    name: 'Estádio do clube', capacity: 22000, env: 'town', corners: false,
    stands: [S('N', 108, 6, 15, 0.7, 1.0, 1.2, 'seat', 'cantilever'), S('S', 108, 6, 13, 0.7, 1.0, 1.2, 'seat', 'cantilever'),
      S('W', 62, 7, 10, 0.6, 0.9, 1.0, 'seat', 'none'), S('E', 62, 7, 10, 0.6, 0.9, 1.0, 'terrace', 'none')],
    lights: { type: 'tower', h: 36, at: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * (PITCH.W / 2 + 18), b * (PITCH.H / 2 + 18)]) },
    board: { side: 'E', h: 14, w: 14 }
  },
  4: {
    name: 'Estádio moderno', capacity: 35000, env: 'city', corners: true,
    stands: [S('N', 116, 7, 19, 0.8, 1.2, 1.2, 'seat', 'cantilever'), S('S', 116, 7, 17, 0.8, 1.2, 1.2, 'seat', 'cantilever'),
      S('W', 72, 8, 14, 0.8, 1.2, 1.2, 'seat', 'cantilever'), S('E', 72, 8, 14, 0.8, 1.2, 1.2, 'seat', 'cantilever')],
    lights: { type: 'tower', h: 42, at: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * (PITCH.W / 2 + 22), b * (PITCH.H / 2 + 22)]) },
    board: { side: 'E', h: 20, w: 16 }
  },
  5: {
    name: 'Estádio nacional', capacity: 52000, env: 'city', corners: true,
    stands: [S('N', 119, 8, 22, 0.9, 1.4, 1.2, 'seat', 'full', { upper: { rows: 10, rise: 1.0, depth: 1.4 } }),
      S('S', 119, 8, 18, 0.9, 1.4, 1.2, 'seat', 'full', { upper: { rows: 8, rise: 1.0, depth: 1.4 } }),
      S('W', 72, 9, 16, 0.9, 1.4, 1.2, 'seat', 'full'), S('E', 72, 9, 16, 0.9, 1.4, 1.2, 'seat', 'full')],
    lights: { type: 'roof', h: 0, at: [] },
    board: { side: 'E', h: 0, w: 18, screen: true }
  }
};

export const levelOf = n => STADIUMS[Math.max(1, Math.min(5, n | 0))] ? Math.max(1, Math.min(5, n | 0)) : 3;

/** Where a stand sits: centre of its front wall and its rotation (local +z points away from the pitch). */
export function standFrame(st) {
  const { W, H } = PITCH;
  if (st.side === 'N') return { x: 0, z: -H / 2 - st.off, ry: Math.PI };
  if (st.side === 'S') return { x: 0, z: H / 2 + st.off, ry: 0 };
  if (st.side === 'W') return { x: -W / 2 - st.off, z: 0, ry: -Math.PI / 2 };
  return { x: W / 2 + st.off, z: 0, ry: Math.PI / 2 };
}

/** The tiers of a stand: the first one, and a second one over its back when it has an upper tier. */
export function tiers(st) {
  const lower = { rows: st.rows, rise: st.rise, depth: st.depth, h0: st.h0, z0: 0 };
  const out = [lower];
  if (st.upper) {
    const topLow = st.h0 + (st.rows - 1) * st.rise;
    out.push({ rows: st.upper.rows, rise: st.upper.rise, depth: st.upper.depth, h0: topLow + 5.5, z0: st.rows * st.depth * 0.55 });
  }
  return out;
}
export const tierTop = (t, r) => t.h0 + r * t.rise;           // height of the top of step r
export const tierZ = (t, r) => t.z0 + r * t.depth;             // where step r starts (front edge)
export const tierBack = t => t.z0 + t.rows * t.depth;          // back edge of the tier
/** Highest point the spectators reach in a stand (the roof goes above it). */
export function standTop(st) { const ts = tiers(st), t = ts[ts.length - 1]; return tierTop(t, t.rows - 1); }
export function standDepth(st) { return Math.max(...tiers(st).map(tierBack)); }
export const AISLE_EVERY = 14;                                 // a stairway every 14 m
export const isAisle = (st, x) => Math.abs(((x + st.len / 2) % AISLE_EVERY) - AISLE_EVERY / 2) < 0.6;

/** The TV gantry on the main stand: above the seats, under the roof (or on a scaffold behind a small stand). */
export function tvCamera(level) {
  const L = STADIUMS[levelOf(level)], N = L.stands.find(s => s.side === 'N');
  const t0 = tiers(N)[0], { H } = PITCH;
  if (N.roof === 'small' || N.roof === 'none') return { y: Math.max(13, standTop(N) + 12), z: -(H / 2 + N.off + standDepth(N) + 6) };   // scaffold behind, high enough to see over the back wall
  const d = Math.min(t0.rows * t0.depth * 0.45, 18), seatY = t0.h0 + (d / t0.depth) * t0.rise;
  const under = standTop(N) + 5.5 - 1.5;                                  // just under the roof
  let y = Math.min(Math.max(13, seatY + 7), under);
  if (N.upper) y = Math.min(y, tiers(N)[1].h0 - 3.4);
  if (y < 13) {
    // low roof: the gantry hangs in front of the roof edge instead
    const depth = standDepth(N), roofD = depth * (N.roof === 'full' ? 0.95 : 0.82) + (N.roof === 'full' ? 4 : 0);
    return { y: 13, z: -(H / 2 + N.off + depth + 0.4 - roofD) + 1.5 };
  }
  return { y, z: -(H / 2 + N.off + d) };
}
