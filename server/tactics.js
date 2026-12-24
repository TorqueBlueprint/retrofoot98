'use strict';
// RetroFoot '98 V13.2 · Tática fina estilo CM: instruções de equipa, por jogador, bolas paradas e plano B.
const OPTIONS = {
  line: ['Recuada', 'Normal', 'Subida'],
  tempo: ['Lento', 'Normal', 'Rápido'],
  width: ['Estreito', 'Normal', 'Largo'],
  pass: ['Curto', 'Misto', 'Direto'],
  mentality: ['Defender', 'Normal', 'Atacar'],
  intensity: ['Baixa', 'Normal', 'Alta'],
  when: ['losing', 'drawing', 'winning']
};
const pick = (v, list, def) => list.includes(v) ? v : def;
const plain = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};

/** Validates and stores team instructions, player instructions, set-piece takers and plan B. */
function setAdvanced(t, body) {
  const x = plain(body.tactics);
  const ids = new Set(t.players.map(p => p.id));
  const setp = {};
  for (const k of ['corner', 'fk', 'pen']) if (x.setp?.[k]) { if (!ids.has(x.setp[k])) throw Error('Marcador de bolas paradas inválido.'); setp[k] = x.setp[k]; }
  t.tactics = {
    line: pick(x.line, OPTIONS.line, 'Normal'), trap: !!x.trap, tempo: pick(x.tempo, OPTIONS.tempo, 'Normal'),
    width: pick(x.width, OPTIONS.width, 'Normal'), pass: pick(x.pass, OPTIONS.pass, 'Misto'), cornerCB: !!x.cornerCB, setp,
    // V16: which ready-made tactic was picked on the board (only a label for the screen)
    preset: pick(x.preset, ['base', 'laterais', 'alas', 'pressao', 'contra', 'meio', 'custom'], undefined)
  };
  if (body.instructions && typeof body.instructions === 'object') {
    const ins = {};
    let markers = 0;
    for (const [pid, v] of Object.entries(body.instructions)) {
      if (!ids.has(pid) || !v) continue;
      const run = Math.max(-1, Math.min(1, Number(v.run) | 0)), shoot = Math.max(-1, Math.min(1, Number(v.shoot) | 0));
      const mark = !!v.mark && markers < 2, stay = !!v.stay;
      // V14.4: tactic-board arrows — where the player moves when the team has the ball (steps: forward/back, left/right)
      // free arrow (board %, from the player's spot); older saves used steps (mx forward, my sideways)
      const num = x => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
      let adx = num(v.adx), ady = num(v.ady);
      if (!adx && !ady && (v.mx || v.my)) { adx = Math.max(-2, Math.min(2, Math.round(num(v.my)))) * 12; ady = -Math.max(-2, Math.min(2, Math.round(num(v.mx)))) * 8; }
      adx = Math.round(Math.max(-45, Math.min(45, adx)) * 10) / 10; ady = Math.round(Math.max(-45, Math.min(45, ady)) * 10) / 10;
      // V14.4: own position on the tactic board (board %: px left→right, py top = attack → bottom = own goal)
      const hasPos = Number.isFinite(Number(v.px)) && Number.isFinite(Number(v.py)) && v.px !== null && v.py !== null && v.px !== '' && v.py !== '';
      const px = hasPos ? Math.round(Math.max(7, Math.min(93, Number(v.px))) * 10) / 10 : undefined, py = hasPos ? Math.round(Math.max(7, Math.min(84, Number(v.py))) * 10) / 10 : undefined;
      if (mark) markers++;
      // V16: the role picked in the tactics screen (only its name; its effect is the instructions above)
      const role = typeof v.role === 'string' && /^[a-z0-9]{1,8}$/.test(v.role) ? v.role : undefined;
      if (run || shoot || mark || stay || adx || ady || hasPos || role) { ins[pid] = { run: stay ? Math.min(0, run) : run, shoot, mark, stay }; if (adx || ady) { ins[pid].adx = adx; ins[pid].ady = ady; } if (hasPos) { ins[pid].px = px; ins[pid].py = py; } if (role) ins[pid].role = role; }
    }
    t.instructions = ins;
  }
  if ('planB' in body) {
    const b = body.planB;
    if (!b || !b.enabled) t.planB = null;
    else {
      const minute = Math.max(20, Math.min(85, Number(b.minute) | 0 || 60));
      t.planB = {
        enabled: true, when: pick(b.when, OPTIONS.when, 'losing'), minute,
        set: {
          m: pick(b.set?.m, OPTIONS.mentality, 'Atacar'), i: pick(b.set?.i, OPTIONS.intensity, 'Alta'),
          line: pick(b.set?.line, OPTIONS.line, 'Normal'), tempo: pick(b.set?.tempo, OPTIONS.tempo, 'Rápido'),
          width: pick(b.set?.width, OPTIONS.width, 'Largo'), pass: pick(b.set?.pass, OPTIONS.pass, 'Direto')
        }
      };
    }
  }
}

/** V16: up to 3 saved tactics per club (Tática 1/2/3). Each one is checked with the same rules as the live tactic. */
function setSlots(t, slots, formations) {
  if (!Array.isArray(slots)) return;
  t.tacticSlots = slots.slice(0, 3).map((sl, i) => {
    if (!sl || typeof sl !== 'object') return null;
    const tmp = { players: t.players };
    setAdvanced(tmp, { tactics: sl.tactics || {}, instructions: sl.instructions || {}, planB: sl.planB || null });
    return {
      name: require('./core').cleanText(sl.name, 20) || `Tática ${i + 1}`,
      formation: typeof sl.formation === 'string' && Object.hasOwn(formations, sl.formation) ? sl.formation : t.formation,
      mentality: pick(sl.mentality, OPTIONS.mentality, 'Normal'), intensity: pick(sl.intensity, OPTIONS.intensity, 'Normal'),
      tactics: tmp.tactics, instructions: tmp.instructions, planB: tmp.planB
    };
  });
  if (Number.isInteger(t.activeSlot) && !t.tacticSlots[t.activeSlot]) t.activeSlot = null;
}

/** Live: activates plan B once when its condition is met. Returns text for the commentary or null. */
function checkPlanB(t, m, side) {
  const pb = t.planB;
  if (!pb?.enabled || m.planB?.[side] || m.minute < pb.minute) return null;
  const diff = side === 'home' ? m.hg - m.ag : m.ag - m.hg;
  const ok = pb.when === 'losing' ? diff < 0 : pb.when === 'drawing' ? diff === 0 : diff > 0;
  if (!ok) return null;
  (m.planB ||= {})[side] = true;
  return pb.set;
}

// ---------------------------------------------------------------- V25: every AI club has a style of its own
// Until V24 they all played 4-4-2, Normal, Normal, so there was nothing to scout. The style comes from the club's id: it is
// the same all season (and in saves from before V25) and nothing has to be stored. Each one mixes settings that pull in
// opposite directions, so that no style is worth more than another and the goals per match stay where they were
// (measured with `node tools/scout-exp.js styles`). One line = one style in one formation; n = how many clubs get it.
const STYLES = [
  { k: 'equilibrio', n: 2, f: '4-4-2', set: {} },
  { k: 'equilibrio', n: 2, f: '4-4-2', set: { pass: 'Direto' } },
  { k: 'pressao', n: 2, f: '4-4-2', set: { i: 'Alta', line: 'Subida', trap: true } },
  { k: 'pressao', n: 1, f: '4-2-4', set: { i: 'Alta', line: 'Subida', trap: true } },
  { k: 'posse', n: 2, f: '4-3-3', set: { pass: 'Curto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'posse', n: 1, f: '3-5-2', set: { pass: 'Curto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'contra', n: 2, f: '4-4-2', set: { pass: 'Direto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'contra', n: 1, f: '5-3-2', set: { pass: 'Direto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'ferrolho', n: 1, f: '4-5-1', set: { m: 'Defender', tempo: 'Lento', pass: 'Direto' } },
  { k: 'alas', n: 2, f: '4-3-3', set: { width: 'Largo', pass: 'Direto' } },
  { k: 'alas', n: 1, f: '3-5-2', set: { width: 'Largo', pass: 'Direto' } },
  { k: 'ataque', n: 2, f: '4-4-2', set: { m: 'Atacar', line: 'Recuada', pass: 'Direto' } },
  { k: 'ataque', n: 1, f: '3-4-3', set: { m: 'Atacar', line: 'Recuada', pass: 'Direto' } }
];
const BAG = STYLES.flatMap(s => Array(s.n).fill(s));
const fullStyle = s => ({ k: s.k, f: s.f, m: 'Normal', i: 'Normal', line: 'Normal', tempo: 'Normal', width: 'Normal', pass: 'Misto', trap: false, ...s.set });
const styleHash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; };
/** How this club plays when no human coaches it. */
function styleOf(t) {
  const h = styleHash(t.id);
  return { ...fullStyle(BAG[h % BAG.length]), cornerCB: (h >>> 16) % 2 === 0 };
}
/** The style's formation if there are enough players fit for it; otherwise the plain 4-4-2. */
function fitFormation(t, f) {
  const counts = require('./core').FORMATIONS[f], ok = p => !(p.injury > 0) && !(p.susp > 0);
  return counts && ['G', 'D', 'M', 'A'].every((pos, i) => t.players.filter(p => p.pos === pos && ok(p)).length >= counts[i]) ? f : '4-4-2';
}
/** Puts the club's style on an AI club before a match (and clears what a coach who has left had prepared). */
function applyStyle(t, formation) {
  const s = styleOf(t);
  t.formation = formation || fitFormation(t, s.f); t.mentality = s.m; t.intensity = s.i;
  t.tactics = { line: s.line, trap: s.trap, tempo: s.tempo, width: s.width, pass: s.pass, cornerCB: s.cornerCB, setp: {} };
  t.instructions = {}; t.planB = null;
}

module.exports = { OPTIONS, STYLES, fullStyle, setAdvanced, setSlots, checkPlanB, styleOf, fitFormation, applyStyle };
