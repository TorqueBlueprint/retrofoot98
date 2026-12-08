// V18: 3D animation rules for one position. Loaded by stadium3d.js through ./index.js.
// Hooks (all optional). Return undefined to fall back to the shared default behaviour in stadium3d.js.
//  clipForAct(p, a, ctx)  -> [clip, duration, fallbackClip, fallbackDuration] | null (no clip) | undefined (default)
//  locomotion(p, m, ctx)  -> true when this hook already chose and played the animation for this frame
//                            m = { speed, real, rate, dt, faceTo, prevReal }
//  idleClip(p, ctx)       -> name of the idle animation to use when standing (or undefined)
export default {};
