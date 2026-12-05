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

/** Validates and stores team instructions, player instructions, set-piece takers and plan B. */
function setAdvanced(t, body) {
  const x = body.tactics || {};
  const ids = new Set(t.players.map(p => p.id));
  const setp = {};
  for (const k of ['corner', 'fk', 'pen']) if (x.setp?.[k]) { if (!ids.has(x.setp[k])) throw Error('Marcador de bolas paradas inválido.'); setp[k] = x.setp[k]; }
  t.tactics = {
    line: pick(x.line, OPTIONS.line, 'Normal'), trap: !!x.trap, tempo: pick(x.tempo, OPTIONS.tempo, 'Normal'),
    width: pick(x.width, OPTIONS.width, 'Normal'), pass: pick(x.pass, OPTIONS.pass, 'Misto'), cornerCB: !!x.cornerCB, setp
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
      if (run || shoot || mark || stay || adx || ady || hasPos) { ins[pid] = { run: stay ? Math.min(0, run) : run, shoot, mark, stay }; if (adx || ady) { ins[pid].adx = adx; ins[pid].ady = ady; } if (hasPos) { ins[pid].px = px; ins[pid].py = py; } }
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

/** Bots get sensible defaults so that the AI also uses the new options. */
function botTactics(t) {
  if (t.tactics) return;
  const r = Math.random();
  t.tactics = { line: r < 0.25 ? 'Recuada' : r > 0.8 ? 'Subida' : 'Normal', trap: Math.random() < 0.15, tempo: 'Normal', width: 'Normal', pass: Math.random() < 0.3 ? 'Direto' : 'Misto', cornerCB: Math.random() < 0.5, setp: {} };
}

module.exports = { OPTIONS, setAdvanced, checkPlanB, botTactics };
