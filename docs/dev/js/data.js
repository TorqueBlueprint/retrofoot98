/* RetroFoot '98 V14 · ligação ao servidor: lista de mundos, mundo aberto, atualizações em tempo real (SSE)
 * com recurso a consultas periódicas, e o resumo compacto das partidas ao vivo. */
import { S, api, emit } from './core.js?v=mxe11yit';

let stream = null, lobby = null, pollTimer = null, liveTimer = null, lobbyTimer = null;
let inflight = null, queued = false, liveInflight = null, liveLast = 0, epoch = 0;

export async function loadWorlds() {
  const r = await api('/worlds');
  S.worlds = r.worlds;
  emit('worlds', S.worlds);
  return S.worlds;
}
export function watchLobby() {
  if (lobby || !S.user) return;
  lobby = new EventSource('api/worlds/stream');
  lobby.addEventListener('update', () => { if (!S.world) loadWorlds().catch(() => {}); });
  lobby.onerror = () => {};
  lobbyTimer = setInterval(() => { if (!S.world && !document.hidden) loadWorlds().catch(() => {}); }, 15000);
}
export function stopLobby() { lobby?.close(); lobby = null; clearInterval(lobbyTimer); lobbyTimer = null; }

export function closeWorld() {
  epoch++;
  stream?.close(); stream = null;
  clearInterval(pollTimer); clearInterval(liveTimer); pollTimer = liveTimer = null;
  inflight = null; queued = false; liveInflight = null;
  S.world = null; S.coach = null;
}

function setConn(mode) { if (S.conn !== mode) { S.conn = mode; emit('conn', mode); } }

export async function openWorld(id, coach = null) {
  closeWorld(); stopLobby();
  const my = epoch;
  S.coach = coach || localStorage.getItem('rf14-coach:' + id) || null; S.coachWorld = id;
  let w;
  try { w = await api('/worlds/' + id); }
  catch (e) { if (S.coach) { S.coach = null; w = await api('/worlds/' + id); } else throw e; }
  if (my !== epoch) return;
  // the remembered coach may have been removed
  if (S.coach && w.actingAs !== S.coach) S.coach = null;
  S.world = w;
  localStorage.setItem('rf14-last-world', id);
  emit('opened', w);
  stream = new EventSource(`api/worlds/${id}/stream`);
  stream.addEventListener('connected', () => { if (S.world?.id !== id) return; setConn('live'); check(); });
  stream.addEventListener('update', e => {
    if (S.world?.id !== id) return; setConn('live');
    let msg = {}; try { msg = JSON.parse(e.data); } catch { /* ignore */ }
    if (msg.revision !== undefined && msg.revision === (S.world.revision || 0)) return;
    (S.world.stage === 'live' ? syncLive() : refresh()).catch(() => {});
  });
  stream.onerror = () => { if (S.world?.id === id) setConn('poll'); };
  pollTimer = setInterval(check, 6000);
  liveTimer = setInterval(() => { if (S.world?.stage === 'live' && !document.hidden) syncLive().catch(() => {}); }, 900);
}

/** Switch the acting coach (several coaches on the same PC). */
export async function setCoach(userId) {
  const w = S.world; if (!w) return;
  S.coach = userId === S.user.id ? null : userId;
  if (S.coach) localStorage.setItem('rf14-coach:' + w.id, S.coach); else localStorage.removeItem('rf14-coach:' + w.id);
  await refresh(true);
}

export async function refresh(force = false) {
  if (!S.world) return;
  if (inflight) { queued = true; return inflight; }
  const id = S.world.id, my = epoch;
  inflight = (async () => {
    const next = await api('/worlds/' + id);
    if (!S.world || S.world.id !== id || my !== epoch) return;
    const prev = S.world;
    const changed = force || (next.revision || 0) !== (prev.revision || 0) || next.roundsPlayed !== prev.roundsPlayed || next.actingAs !== prev.actingAs;
    S.world = next;
    if (next.stage !== prev.stage) emit('stage', { from: prev.stage, to: next.stage, prev, next });
    if (changed) emit('world', { prev, next });
  })();
  try { await inflight; } finally {
    inflight = null;
    if (queued) { queued = false; queueMicrotask(() => refresh().catch(() => {})); }
  }
}

async function check() {
  if (!S.world || inflight || document.hidden) return;
  if (S.world.stage === 'live') return syncLive();
  const id = S.world.id, my = epoch;
  try {
    const r = await api(`/worlds/${id}/revision`);
    if (!S.world || S.world.id !== id || my !== epoch) return;
    if (S.conn !== 'live') setConn('poll');
    if (r.revision !== (S.world.revision || 0) || r.roundsPlayed !== S.world.roundsPlayed) await refresh();
  } catch { setConn('connecting'); }
}

/** Compact snapshot of the live round: own match in full, the others only score and clock. */
export async function syncLive() {
  if (!S.world || S.world.stage !== 'live') return;
  if (liveInflight) return liveInflight;
  const wait = 450 - (Date.now() - liveLast);
  if (wait > 0) { await new Promise(r => setTimeout(r, wait)); if (liveInflight) return liveInflight; }
  const id = S.world.id, my = epoch;
  liveInflight = (async () => {
    liveLast = Date.now();
    const f = await api(`/worlds/${id}/live-frame`);
    if (!S.world || S.world.id !== id || my !== epoch) return;
    if (f.stage !== 'live' || !S.world.live) return refresh();
    if (f.revision < (S.world.revision || 0)) return;
    const old = S.world;
    const matches = old.live.matches.map(m => {
      if (f.match && m.id === f.match.id) return f.match;
      const s = f.scores?.find(q => q.id === m.id);
      return s ? { ...m, minute: s.minute, phase: s.phase, hg: s.hg, ag: s.ag, pens: s.pens } : m;
    });
    S.world = { ...old, revision: f.revision, live: { ...old.live, matches } };
    emit('live', { prev: old, next: S.world });
  })();
  try { return await liveInflight; } finally { liveInflight = null; }
}

window.addEventListener('focus', () => { if (S.world) check(); else if (S.user) loadWorlds().catch(() => {}); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (S.world) check(); else if (S.user) loadWorlds().catch(() => {}); } });
