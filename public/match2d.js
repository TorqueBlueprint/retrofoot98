/* RetroFoot '98 · Ecrã de jogo 2D (V13)
 * Desenha exatamente as posições calculadas pelo motor do servidor.
 * Recebe "frames" compactos e reproduz com um pequeno atraso (buffer)
 * para que a imagem seja fluida mesmo com uma ligação instável.
 *
 * Frame: [tick, relógio(s), bolaX, bolaY, bolaZ, dono, golosCasa, golosFora, x0, y0, x1, y1, ...] (decímetros)
 */
'use strict';
(function (global) {
  const W = 105, H = 68, M = 4;              // pitch metres + margin
  const IDX0 = 8;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  function create(canvas, opts = {}) {
    const ctx = canvas.getContext('2d');
    const st = {
      frames: [], roster: [], hz: 15, playhead: null, last: performance.now(), raf: 0, alive: true,
      colors: opts.colors || { home: ['#e8e8e8', '#1b1b1b'], away: ['#d23a3a', '#ffffff'] },
      names: opts.names || ['Casa', 'Fora'], highlightSide: opts.side ?? null,
      shown: null, moments: [], cam: null, caption: null, phase: 'first', onFrame: opts.onFrame || null, flash: null, lastScore: null, trail: []
    };
    const DELAY = 1.1; // seconds of buffer

    function resize() {
      const dpr = Math.min(2, global.devicePixelRatio || 1);
      const ratio = (W + 2 * M) / (H + 2 * M);
      const box = canvas.parentElement;
      let cssW, cssH;
      if (box && box.classList.contains('stage') && box.clientHeight > 0) {
        // the stage has a fixed shape (16:9): fit the whole pitch inside it, nothing cut off
        cssW = Math.min(box.clientWidth, box.clientHeight * ratio); cssH = cssW / ratio;
        canvas.style.width = cssW + 'px';
        canvas.style.marginTop = Math.max(0, (box.clientHeight - cssH) / 2) + 'px';
      } else {
        cssW = canvas.clientWidth || canvas.width; cssH = cssW / ratio;
      }
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) { canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); }
      canvas.style.height = cssH + 'px';
    }

    function push(data) {
      if (!data) return;
      if (data.roster?.length) st.roster = data.roster;
      if (data.hz) st.hz = data.hz;
      if (data.phase) st.phase = data.phase;
      for (const mo of data.moments || []) if (!st.moments.some(x => x.tick === mo.tick && x.text === mo.text)) st.moments.push(mo);
      if (st.moments.length > 60) st.moments.splice(0, st.moments.length - 60);
      const lastTick = st.frames.length ? st.frames[st.frames.length - 1][0] : -1;
      for (const f of data.frames || []) if (f[0] > lastTick) st.frames.push(f);
      const keep = opts.keep || 1200; if (st.frames.length > keep) st.frames.splice(0, st.frames.length - keep);
    }
    function latestTick() { return st.frames.length ? st.frames[st.frames.length - 1][0] : 0; }

    // ---------------------------------------------------------------- drawing helpers
    let S = 10, OX = 0, OY = 0;
    // The 3D cameras (and the 3D radar) look at the pitch from the main stand, on the engine's y = 0 touchline, so
    // there engine x grows to the LEFT and engine y grows AWAY from the viewer (up). The 2D view used to draw the raw
    // engine axes (x to the right, y down), i.e. the picture turned by 180 degrees: each team attacked the opposite
    // side from the 3D view. Turn the 2D view the same way as the 3D one (a rotation, not a mirror).
    const px = x => OX + (W - x + M) * S, py = y => OY + (H - y + M) * S;
    const ROT = Math.PI; // canvas angles of arcs turn with the picture
    // a rectangle given in engine metres (any corner order) -> canvas rectangle
    const rectE = (x0, y0, x1, y1) => { const a = px(x0), b = px(x1), c = py(y0), d = py(y1); return [Math.min(a, b), Math.min(c, d), Math.abs(b - a), Math.abs(d - c)]; };

    function drawPitch() {
      const w = canvas.width, h = canvas.height;
      S = w / (W + 2 * M); OX = 0; OY = 0;
      ctx.fillStyle = '#2f6b2f'; ctx.fillRect(0, 0, w, h);
      // mowing stripes
      const stripes = 14;
      for (let i = 0; i < stripes; i++) { ctx.fillStyle = i % 2 ? '#3a7d37' : '#367534'; const r = rectE(i * W / stripes, 0, (i + 1) * W / stripes, H); ctx.fillRect(r[0], r[1], r[2] + 1, r[3]); }
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.2, S * 0.14);
      ctx.strokeRect(...rectE(0, 0, W, H));
      ctx.beginPath(); ctx.moveTo(px(W / 2), py(0)); ctx.lineTo(px(W / 2), py(H)); ctx.stroke();
      ctx.beginPath(); ctx.arc(px(W / 2), py(H / 2), 9.15 * S, 0, Math.PI * 2); ctx.stroke();
      dot(W / 2, H / 2);
      for (const right of [false, true]) {
        const x0 = right ? W - 16.5 : 0, x1 = right ? W - 5.5 : 0;
        ctx.strokeRect(...rectE(x0, H / 2 - 20.16, x0 + 16.5, H / 2 + 20.16));
        ctx.strokeRect(...rectE(x1, H / 2 - 9.16, x1 + 5.5, H / 2 + 9.16));
        dot(right ? W - 11 : 11, H / 2);
        ctx.beginPath(); ctx.arc(px(right ? W - 11 : 11), py(H / 2), 9.15 * S, (right ? Math.PI * 0.705 : -Math.PI * 0.295) + ROT, (right ? Math.PI * 1.295 : Math.PI * 0.295) + ROT); ctx.stroke();
        // goal + net (2 m deep, like the 3D goal and the engine's net)
        const gx = right ? W : -2;
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(...rectE(gx, H / 2 - 3.66, gx + 2, H / 2 + 3.66));
        ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.strokeRect(...rectE(gx, H / 2 - 3.66, gx + 2, H / 2 + 3.66));
        ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1;
        for (let k = 1; k < 7; k++) { ctx.beginPath(); ctx.moveTo(px(gx), py(H / 2 - 3.66 + k * 1.046)); ctx.lineTo(px(gx + 2), py(H / 2 - 3.66 + k * 1.046)); ctx.stroke(); }
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.2, S * 0.14);
      }
      for (const [cx, cy, a0] of [[0, 0, 0], [W, 0, Math.PI / 2], [W, H, Math.PI], [0, H, -Math.PI / 2]]) { ctx.beginPath(); ctx.arc(px(cx), py(cy), S, a0 + ROT, a0 + ROT + Math.PI / 2); ctx.stroke(); }
    }
    function dot(x, y) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px(x), py(y), Math.max(1.5, S * 0.22), 0, Math.PI * 2); ctx.fill(); }

    function drawPlayer(x, y, side, info, owner) {
      const [main, trim] = st.colors[side === 0 ? 'home' : 'away'];
      const dpr = Math.min(2, global.devicePixelRatio || 1), r = Math.max(S * 1.15, 7.5 * dpr), X = px(x), Y = py(y);
      ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(X + r * 0.25, Y + r * 0.35, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = info?.pos === 'G' ? (side === 0 ? '#e9d23a' : '#36c26b') : main;
      ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1.3, S * 0.2); ctx.strokeStyle = owner ? '#fff35c' : trim; ctx.stroke();
      if (info) {
        ctx.fillStyle = info.pos === 'G' ? '#111' : trim; ctx.font = `800 ${Math.round(r * 1.05)}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(info.n), X, Y + r * 0.05);
        if (info.yc) { ctx.fillStyle = '#ffd400'; ctx.fillRect(X + r * 0.55, Y - r * 1.15, r * 0.45, r * 0.6); }
        if (info.inj) { ctx.fillStyle = '#fff'; ctx.fillRect(X - r * 1.05, Y - r * 1.25, r * 0.55, r * 0.55); ctx.fillStyle = '#d22'; ctx.fillRect(X - r * 0.9, Y - r * 1.15, r * 0.25, r * 0.35); }
      }
      if (owner) {
        ctx.beginPath(); ctx.strokeStyle = 'rgba(255,243,92,.85)'; ctx.lineWidth = Math.max(1, S * 0.12); ctx.arc(X, Y, r * 1.6, 0, Math.PI * 2); ctx.stroke();
        if (info) {
          const label = `${info.n}. ${info.nm}`;
          const fs = Math.max(S * 1.25, 11 * dpr), pad = fs * 0.5;
          ctx.font = `700 ${Math.round(fs)}px Arial, sans-serif`;
          const tw = ctx.measureText(label).width + pad * 2, bh = fs * 1.55, bx = clamp(X - tw / 2, 2, canvas.width - tw - 2), by = Math.max(2, Y - r * 2.2 - bh);
          ctx.fillStyle = 'rgba(8,20,12,.85)'; ctx.fillRect(bx, by, tw, bh);
          ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(label, bx + pad, by + bh / 2);
        }
      }
    }

    // referee follows the play diagonally; assistants run along the touchlines level with the second-last defender
    function stepRefs(dt, bx, by, xs) {
      // like the 3D view: the assistant on the y = 0 touchline (near side, by the main stand) covers the x > W/2 half
      if (!st.refs) st.refs = [{ role: 'ref', x: W / 2 - 6, y: H / 2 + 8 }, { role: 'ar1', x: W / 2 + 10, y: -1.2 }, { role: 'ar2', x: W / 2 - 10, y: H + 1.2 }];
      const rate = clamp((st.hz || 10) / 10, 0.5, 6);
      const right = xs.filter(x => x > W / 2).sort((p, q) => q - p), left = xs.filter(x => x < W / 2).sort((p, q) => p - q);
      for (const o of st.refs) {
        let tx, ty;
        if (o.role === 'ref') { const cx = bx - W / 2; tx = clamp(W / 2 + cx * 0.85 - Math.sign(cx || 1) * 5, 12, W - 12); ty = clamp(by + (by > H / 2 ? -7 : 7), 5, H - 5); }
        else if (o.role === 'ar1') { tx = clamp(Math.max(bx, right[1] ?? W / 2, W / 2), W / 2, W); ty = -1.2; }
        else { tx = clamp(Math.min(bx, left[1] ?? W / 2, W / 2), 0, W / 2); ty = H + 1.2; }
        const dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy), step = Math.min(d, 7.5 * rate * dt);
        if (d > 0.01) { o.x += dx / d * step; o.y += dy / d * step; }
        if (o.flag > 0) o.flag -= dt;
      }
    }
    function drawRef(o) {
      const dpr = Math.min(2, global.devicePixelRatio || 1), r = Math.max(S * 0.85, 5.5 * dpr), X = px(o.x), Y = py(o.y);
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(X + r * 0.25, Y + r * 0.3, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#151515'; ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1.2, S * 0.16); ctx.strokeStyle = '#f0c419'; ctx.stroke();
      if (o.role !== 'ref') { // the flag: raised (up) for offside, otherwise held down
        const up = o.flag > 0, fx = X + r * 0.9, fy = up ? Y - r * 2.4 : Y - r * 0.2;
        ctx.strokeStyle = '#ddd'; ctx.lineWidth = Math.max(1, S * 0.1); ctx.beginPath(); ctx.moveTo(fx, Y); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.fillStyle = '#ffd400'; ctx.fillRect(fx, fy, r * 0.9, r * 0.7); ctx.fillStyle = '#e02020'; ctx.fillRect(fx, fy, r * 0.45, r * 0.35);
      }
    }
    function drawBall(x, y, z) {
      const dpr = Math.min(2, global.devicePixelRatio || 1), X = px(x), Y = py(y), lift = z * S * 0.8, r = Math.max(S * 0.5, 3.6 * dpr); // same size at any height, like the 3D ball (the shadow shows the height)
      ctx.fillStyle = `rgba(0,0,0,${Math.max(0.12, 0.38 - z * 0.05)})`; ctx.beginPath(); ctx.ellipse(X, Y + S * 0.15, S * 0.55, S * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      if (z > 0.6) { ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X, Y - lift + r); ctx.stroke(); ctx.setLineDash([]); }
      for (let i = 0; i < st.trail.length; i++) { const t = st.trail[i]; ctx.fillStyle = `rgba(255,255,255,${0.05 + i / st.trail.length * 0.18})`; ctx.beginPath(); ctx.arc(px(t[0]), py(t[1]) - t[2] * S * 0.8, r * 0.7, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1, S * 0.1);
      ctx.beginPath(); ctx.arc(X, Y - lift, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Front view of the goal during shots: shows clearly if the ball goes over the bar, wide or in.
    function drawGoalCam(cam, now) {
      const w = canvas.width, bw = Math.round(w * 0.24), bh = Math.round(bw * 0.5);
      const onRight = px(cam.right ? W : 0) > w / 2; // the goal's side of the screen (the view is turned)
      const bx = onRight ? w - bw - S * 2 : S * 2, by = S * 1.2;
      ctx.save();
      ctx.fillStyle = 'rgba(8,22,14,.88)'; ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
      ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip();
      const span = 16, sc = bw / span, gy = by + bh * 0.84;            // 14 m across, ground line
      const X = yy => bx + bw / 2 + (cam.right ? (yy - H / 2) : (H / 2 - yy)) * sc; // viewed from the pitch
      const Z = zz => gy - zz * sc;
      ctx.fillStyle = '#2f6b2f'; ctx.fillRect(bx, gy, bw, by + bh - gy);
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(bx + bw / 2 - 3.66 * sc, Z(2.44), 7.32 * sc, 2.44 * sc);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2, sc * 0.18);
      ctx.beginPath(); ctx.moveTo(bx + bw / 2 - 3.66 * sc, gy); ctx.lineTo(bx + bw / 2 - 3.66 * sc, Z(2.44)); ctx.lineTo(bx + bw / 2 + 3.66 * sc, Z(2.44)); ctx.lineTo(bx + bw / 2 + 3.66 * sc, gy); ctx.stroke();
      for (let i = 0; i < cam.pts.length; i++) { const p = cam.pts[i]; ctx.fillStyle = `rgba(255,255,255,${0.1 + 0.5 * i / cam.pts.length})`; ctx.beginPath(); ctx.arc(X(p[0]), Z(p[1]), Math.max(2, sc * 0.18), 0, Math.PI * 2); ctx.fill(); }
      const last = cam.pts[cam.pts.length - 1];
      if (last) { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(X(last[0]), Z(last[1]), Math.max(3, sc * 0.3), 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      if (cam.label) { ctx.fillStyle = cam.label === 'GOLO!' ? '#d8ff6a' : '#ffd36b'; ctx.font = `900 ${Math.round(bh * 0.2)}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(cam.label, bx + bw / 2, by + 4); }
      ctx.restore();
    }
    const RES_LABEL = { over: 'POR CIMA!', wide: 'AO LADO!', save: 'DEFESA!', block: 'BLOQUEADO!', goal: 'GOLO!' };

    function overlay(text, sub) {
      ctx.fillStyle = 'rgba(5,18,10,.55)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#d8ff6a'; ctx.font = `900 ${Math.round(S * 5)}px Arial, sans-serif`; ctx.fillText(text, canvas.width / 2, canvas.height / 2 - S * 2);
      if (sub) { ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(S * 3)}px Arial, sans-serif`; ctx.fillText(sub, canvas.width / 2, canvas.height / 2 + S * 3); }
    }

    // ---------------------------------------------------------------- playback
    function sample(tick) {
      const fs = st.frames; if (!fs.length) return null;
      if (tick <= fs[0][0]) return { a: fs[0], b: fs[0], t: 0 };
      let lo = 0, hi = fs.length - 1;
      if (tick >= fs[hi][0]) return { a: fs[hi], b: fs[hi], t: 0 };
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fs[mid][0] <= tick) lo = mid; else hi = mid; }
      const a = fs[lo], b = fs[hi];
      return { a, b, t: clamp((tick - a[0]) / Math.max(1, b[0] - a[0]), 0, 1) };
    }

    function loop(now) {
      if (!st.alive) return;
      st.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - st.last) / 1000); st.last = now;
      if (!canvas.isConnected) return;
      resize();
      const latest = latestTick();
      const target = latest - DELAY * st.hz;
      if (st.paused) { /* debug / replay seek */ }
      else if (st.free) st.playhead += dt * st.hz;
      else if (st.playhead === null || target - st.playhead > st.hz * 6 || st.playhead > latest + 2) st.playhead = Math.max(st.frames[0]?.[0] || 0, target);
      else {
        const lag = target - st.playhead;
        const rate = clamp(1 + lag / (st.hz * 1.5), 0.6, 1.8);
        st.playhead = Math.min(latest, st.playhead + dt * st.hz * rate);
      }
      drawPitch();
      const s = sample(st.playhead);
      if (!s) { overlay('A AGUARDAR', 'Ligação ao jogo…'); return; }
      const { a, b, t } = s, L = (i) => (a[i] + (b[i] - a[i]) * t) / 10;
      const n = (a.length - IDX0) / 2;
      const own = t < 0.5 ? a[5] : b[5];
      const bx = L(2), by = L(3), bz = L(4);
      // officials (referee + assistants), drawn under the players
      const xs = [];
      for (let i = 0; i < n; i++) if (a[IDX0 + 2 * i] > -90) xs.push(L(IDX0 + 2 * i));
      for (const mo of st.moments) if (mo.res === 'offside' && !mo.flagged && mo.tick <= st.playhead && mo.tick > st.playhead - 20) {
        mo.flagged = true; const k = st.roster.findIndex(r => r.id === mo.pid); const ox = k >= 0 ? L(IDX0 + 2 * k) : bx;
        const o = st.refs?.find(q => q.role === (ox > W / 2 ? 'ar1' : 'ar2')); if (o) o.flag = 2.2;
        if (mo.off?.m >= 1) st.offLine = { d: mo.off, t: 2.2 };   // V22: only when he really stood beyond the line as the ball was played
      }
      if (st.offLine) {
        // V22: the offside line for a moment (blue through the second-last defender, red through the attacker, the gap shaded)
        const q = st.offLine, k = clamp(q.t / 0.4, 0, 1), xl = px(q.d.line / 10), xa = px(q.d.ax / 10), y0 = py(0), y1 = py(H);
        ctx.save(); ctx.globalAlpha = k;
        ctx.fillStyle = 'rgba(255,42,42,.28)'; ctx.fillRect(Math.min(xl, xa), Math.min(y0, y1), Math.abs(xa - xl), Math.abs(y1 - y0));
        ctx.lineWidth = Math.max(1.5, S * 0.2);
        for (const [x, c] of [[xl, '#1e6bff'], [xa, '#ff2a2a']]) { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke(); }
        ctx.restore();
        if ((q.t -= dt) <= 0) st.offLine = null;
      }
      stepRefs(dt, bx, by, xs);
      for (const o of st.refs) drawRef(o);
      // players
      for (let i = 0; i < n; i++) {
        const xa = a[IDX0 + 2 * i], xb = b[IDX0 + 2 * i];
        if (xa <= -90 || xb <= -90) continue;
        const info = st.roster[i];
        drawPlayer(L(IDX0 + 2 * i), L(IDX0 + 2 * i + 1), info ? info.s : (i < 11 ? 0 : 1), info, i === own);
      }
      // V21: fouls read at a glance: "FALTA!" over the spot, the fouled player ringed while he is down, the card held
      // over the booked player, and the 9.15 m circle the opponents must leave while the free kick waits
      for (const fo of st.moments) {
        if (fo.seen2d || fo.tick > st.playhead || fo.tick < st.playhead - 25) continue;
        if (fo.res === 'foul') { fo.seen2d = true; const pen = /^Penálti/.test(fo.text || ''); st.caption = { text: pen ? 'PENÁLTI!' : 'FALTA!', at: now, long: true }; st.foul = { tick: fo.tick, pid: fo.pid, circle: !pen }; }
        else if (fo.res === 'card' || fo.res === 'red') { fo.seen2d = true; st.booked = { tick: fo.tick, pid: fo.pid, red: fo.res === 'red' }; }
      }
      const at2d = id => { const k = st.roster.findIndex(r => r.id === id); return k >= 0 && a[IDX0 + 2 * k] > -90 && b[IDX0 + 2 * k] > -90 ? [px(L(IDX0 + 2 * k)), py(L(IDX0 + 2 * k + 1))] : null; };
      if (st.foul) {
        const since = st.playhead - st.foul.tick, still = own < 0 && Math.hypot(b[2] - a[2], b[3] - a[3]) < 2;
        if (since < 0 || since > 160 || (since > 12 && !still)) st.foul = null;
        else {
          const q = since < 34 ? at2d(st.foul.pid) : null;
          ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1.5, S * 0.22); ctx.setLineDash([S * 0.7, S * 0.5]);
          if (q) { ctx.beginPath(); ctx.arc(q[0], q[1], S * 2.1, 0, Math.PI * 2); ctx.stroke(); }
          if (st.foul.circle && since > 8 && still) { ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(px(bx), py(by), 9.15 * S, 0, Math.PI * 2); ctx.stroke(); }
          ctx.restore();
        }
      }
      if (st.booked) {
        const since = st.playhead - st.booked.tick, q = since >= 20 && since < 45 ? at2d(st.booked.pid) : null;
        if (since < 0 || since >= 45) st.booked = null;
        else if (q) { ctx.save(); ctx.fillStyle = st.booked.red ? '#e02020' : '#ffd400'; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = Math.max(1, S * 0.15); ctx.beginPath(); ctx.rect(q[0] - S * 0.8, q[1] - S * 5, S * 1.6, S * 2.3); ctx.fill(); ctx.stroke(); ctx.restore(); }
      }
      st.trail.push([bx, by, bz]); if (st.trail.length > 6) st.trail.shift();
      if (own >= 0) st.trail.length = 0;
      drawBall(bx, by, bz);
      // goal cam: ball travelling fast toward a goal and close to it
      {
        // speed of approach to each goal (m/s of engine time)
        const dt0 = Math.max(1, b[0] - a[0]) / 10, dg = (gx, f) => Math.hypot(gx - f[2] / 10, H / 2 - f[3] / 10);
        const apR = (dg(W, a) - dg(W, b)) / dt0, apL = (dg(0, a) - dg(0, b)) / dt0;
        const nearR = bx > W - 26 && apR > 9, nearL = bx < 26 && apL > 9;
        // only for shots: the engine marks every shot (goal, save, wide, over, block); passes and crosses into the box do not open it
        const shotNow = st.moments.some(x => x.res && x.res !== 'foul' && x.res !== 'offside' && x.tick >= st.playhead - 3 && x.tick <= st.playhead + 20);
        if (own < 0 && shotNow && (nearR || nearL)) {
          if (!st.cam || now - st.cam.at > 2500) st.cam = { right: nearR, pts: [], at: now, label: '' };
          st.cam.at = now; st.cam.pts.push([by, bz]); if (st.cam.pts.length > 14) st.cam.pts.shift();
        }
        const mo = st.moments.find(x => x.res && !['foul', 'offside', 'injury', 'card', 'red'].includes(x.res) && x.tick <= st.playhead && x.tick > st.playhead - 25 && !x.shown);
        if (mo) { mo.shown = true; if (st.cam && now - st.cam.at < 1500) { st.cam.label = RES_LABEL[mo.res] || ''; st.cam.at = now; } st.caption = { text: RES_LABEL[mo.res], at: now }; }
        if (st.cam && now - st.cam.at < 1600) drawGoalCam(st.cam, now); else if (st.cam && now - st.cam.at >= 1600) st.cam = null;
        if (st.caption && st.caption.text && st.caption.text !== 'GOLO!' && now - st.caption.at < (st.caption.long ? 2200 : 1400)) {
          ctx.save(); ctx.globalAlpha = Math.min(1, (1 - (now - st.caption.at) / (st.caption.long ? 2200 : 1400)) * (st.caption.long ? 2.5 : 1)); ctx.fillStyle = '#ffd36b'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = S * 0.4;
          ctx.font = `900 ${Math.round(S * 2.6)}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const cx = px(clamp(bx, 15, W - 15)), cy = clamp(py(by) - 6 * S, py(H - 4), py(4)); // 6 m above the ball on screen
          ctx.strokeText(st.caption.text, cx, cy); ctx.fillText(st.caption.text, cx, cy); ctx.restore();
        }
      }
      const clock = a[1], hg = a[6], ag = a[7];
      if (st.lastScore && (hg > st.lastScore[0] || ag > st.lastScore[1])) st.flash = { at: now, side: hg > st.lastScore[0] ? 0 : 1 };
      st.lastScore = [hg, ag];
      if (st.flash && now - st.flash.at < 2600) {
        const k = 1 - (now - st.flash.at) / 2600;
        ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.6); overlay('GOLO!', st.names[st.flash.side]); ctx.restore();
      }
      if (st.phase === 'halftime' && st.playhead >= latest - 1) overlay('INTERVALO', `${hg} – ${ag}`);
      if (st.phase === 'finished' && st.playhead >= latest - 1) overlay('FIM DO JOGO', `${hg} – ${ag}`);
      st.onFrame?.({ clock, hg, ag, owner: own >= 0 ? st.roster[own] : null, playhead: st.playhead, bx, by, bz });
    }
    st.raf = requestAnimationFrame(loop);

    return {
      push, latestTick,
      seek(t) { st.playhead = t; st.paused = true; }, play(t) { st.playhead = t; st.paused = false; st.free = true; }, resume() { st.paused = false; },
      setColors(c) { st.colors = c; }, setNames(n) { st.names = n; },
      destroy() { st.alive = false; cancelAnimationFrame(st.raf); },
      get canvas() { return canvas; }
    };
  }

  global.RF2D = { create, minuteFromClock: c => Math.min(c >= 2700 ? 90 : 45, Math.floor(c / 60) + 1) };
})(typeof window !== 'undefined' ? window : globalThis);
