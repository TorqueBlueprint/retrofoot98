// V18: per-position 3D animation rules (goalkeeper, defenders, midfielders, forwards).
// stadium3d.js asks the player's position module first and keeps its shared defaults when a hook returns undefined.
import gk from './gk.js?v=mxer184p';
import def from './def.js?v=mxer184p';
import mid from './mid.js?v=mxer184p';
import att from './att.js?v=mxer184p';
export const ROLE_ANIM = { G: gk, D: def, M: mid, A: att };
