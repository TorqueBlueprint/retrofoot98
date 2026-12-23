/* RetroFoot '98 V14 · Estádio 3D.
 * Campo com as medidas reais (105 × 68 m), balizas de 7,32 × 2,44 m, bancadas com público, torres de iluminação
 * e os 22 jogadores animados (modelo e animações Mixamo do estádio da Motoropolis).
 * O servidor continua a mandar: cada frame traz a posição exata dos jogadores e da bola; aqui só se desenha
 * e se escolhem as animações (correr, sprint, conduzir, rematar, cabecear, carrinho, defesas do guarda-redes…). */
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';
import { clone as cloneSkinned } from '../vendor/three/SkeletonUtils.js';
import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';
import { EffectComposer } from '../vendor/three/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../vendor/three/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../vendor/three/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from '../vendor/three/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from '../vendor/three/jsm/postprocessing/OutputPass.js';
import { ROLE_ANIM } from './anim3d/index.js?v=my0kvggp';
import { trackFrames, setWindow, motion, freeMotion, initLegs, fadeLegs, steer, stepLegs, leanLegs, freeFeet, plantFeet, plantKeeper, isLegs, startOver, overTail, LEG_CLIPS, OVER_LEGS, OVER_CONTACT } from './anim3d/legs.js?v=my0kvggp';
import { turnStep, speedAt, gesture, gestureStep, finishSlide } from './anim3d/outfield.js?v=my0kvggp';
import { isCut, dribbleBall, afterKick, deadBall, ballInNet, spinBall, drawnHeight, BALL_R, leadEye } from './anim3d/ball.js?v=my0kvggp';   // V23
import { goalScene, sceneStep, stop as stopScene } from './anim3d/celebrate.js?v=my0kvggp';
import { STADIUMS, levelOf, standFrame, tiers, tierTop, tierZ, isAisle, standTop, standDepth, tvCamera, PITCH } from './stadiums.js?v=my0kvggp';

const W = 105, H = 68, IDX0 = 8;
const GOAL_W = 7.32, GOAL_H = 2.44;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const toX = x => x - W / 2, toZ = y => y - H / 2;
const ONE_SHOTS = ['Pass_Run', 'Scissor_Kick', 'KneeSlide', 'Penalty_B', 'Receive_Ball', 'Trap_C', 'Header_A', 'Spin', 'GK_Catch4', 'GK_Catch3', 'GK_Catch1', 'GK_Scoop2', 'GK_BodyBlock', 'GK_DropKick2', 'GK_Overhand', 'Cheer', 'FistPump', 'Excited', 'Clapping', 'Defeated', 'Angry', 'Surprised', 'SweepFall', 'Stumble', 'KnockedDown', 'Trip', 'GetUp', 'GK_Dive_Right', 'GK_Dive_Left', 'GK_Block', 'GK_Catch_Stand', 'GK_Catch_Run', 'GK_Scoop', 'Ref_Card', 'Ref_Point', 'Header_Stand', 'Header_Jump', 'Injured_Down', 'Penalty_Kick', 'Slide_Tackle', 'Arguing', 'Tripping', 'Kick_Soccerball', 'Soccer_Header', 'Soccer_Tackle', 'Goalkeeper_Diving_Save', 'Goalkeeper_Catch', 'Victory', 'Disappointed', 'Throw_In', 'Soccer_Pass', 'Strike', 'Fall_Flat', 'GK_Drop_Kick', 'GK_Throw', 'Celebrate_Victory', 'Celebrate_Fist_Pump', 'Strike_Run', 'Run_Turn_180', 'Turn_L90', 'Turn_R90', 'Run_Stop', 'Idle_Sprint', 'Stand_Up', 'Sprint_Turn', 'Walk_Turn_180', 'Walk_Start'];
// where the foot (or hand) meets the ball in each clip: the clip starts just before that moment
// V16: contact moments measured on the animations (fastest foot / highest head / hands furthest out)
const CONTACT = { Pass_Run: 0.5, Scissor_Kick: 0.8, Soccer_Pass: 0.43, Strike: 0.47, Strike_Run: 0.5, Kick_Soccerball: 0.43, GK_Drop_Kick: 2.1, GK_Throw: 1.6, Penalty_Kick: 0.77, Header_Jump: 1.13, Soccer_Header: 1.13, Header_Stand: 0.5,
  GK_Dive_Right: 0.97, GK_Dive_Left: 0.97, Goalkeeper_Diving_Save: 0.97, GK_Catch_Stand: 0.83, GK_Catch_Run: 1.6, GK_Scoop: 0.87, GK_Block: 1.2, Goalkeeper_Catch: 1.2, Throw_In: 1.5,
  Soccer_Tackle: 0.45, Slide_Tackle: 0.45,
  // new library (anims_v5)
  Receive_Ball: 0.8, Trap_C: 1.9, Header_A: 1.27, Spin: 0.23, GK_Catch4: 0.85, GK_Catch3: 1.5, GK_Catch1: 1.0, GK_Scoop2: 1.0, GK_BodyBlock: 1.0, GK_DropKick2: 2.13, GK_Overhand: 1.8, Penalty_B: 0.73, Kick_B: 0.43, Throw_In2: 1.5 };
// V23: ...and laid over the legs (anim3d/legs.js). The kicks were timed on the foot's fastest moment, when it is already waist
// high and half a metre past the ball: measured again as the moment it goes through a ball on the grass
Object.assign(CONTACT, { Strike: 0.42, Soccer_Pass: 0.46, Penalty_Kick: 0.74, Penalty_B: 0.745 }, OVER_CONTACT);
const NOT_SHOT = new Set(['foul', 'offside', 'injury', 'card', 'red']); // moments that are not shots (no slow motion)
const CARD_LAG = 20; // V21: match ticks between the whistle for a foul and the card (the referee gets to the spot first)
const CELEBRATIONS = ['Victory', 'Celebrate_Victory', 'Celebrate_Fist_Pump', 'Cheer', 'FistPump', 'Excited', 'Clapping'];
const DEJECTED = ['Disappointed', 'Defeated', 'Angry', 'Surprised'];
// V16: ball actions sent by the engine (server/engine.js ACT_FIELDS):
//   [tick, f, kind, player, side, x0, y0, x1, y1, apex, speed, curve, outcome, restart] (lengths in decimetres)
// The action happens at (tick - 1 + f) on the frame timeline; trailing empty fields may be missing.
const A_TICK = 0, A_F = 1, A_KIND = 2, A_P = 3, A_X0 = 5, A_Y0 = 6, A_X1 = 7, A_Y1 = 8, A_APEX = 9, A_OUT = 12, A_RS = 13;
const actTime = a => a[A_TICK] - 1 + (a[A_F] || 0);
const visTime = a => a.vt ?? actTime(a);   // V22: when the ball is really at the player (touchMoment in anim3d/outfield.js)
const KICK_KINDS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
// kinds whose apex is the top of the ball's flight (for ctrl, int and save it is the height of the ball at the touch)
const FLIGHT_KINDS = new Set(['long', 'cross', 'clear', 'shot', 'header', 'volley', 'pen', 'block', 'pass', 'through']);
// contact moments not in CONTACT (estimated, used only when an action schedules the clip)
const ACT_CONTACT = { Throw_In: 1.25, Soccer_Header: 0.9, Header_Stand: 0.45, Soccer_Tackle: 0.45, Slide_Tackle: 0.4, GK_Catch_Stand: 0.55, GK_Catch_Run: 0.6, GK_Scoop: 0.6, GK_Block: 0.35, Goalkeeper_Catch: 0.6, Goalkeeper_Diving_Save: 0.6 };
const ENGINE_DT = 0.1, GRAVITY = 9.8;
const ACTION_CLIPS = new Set(['Pass_Run', 'Scissor_Kick', 'Receive_Ball', 'Trap_C', 'Header_A', 'Spin', 'GK_Catch4', 'GK_Catch3', 'GK_Catch1', 'GK_Scoop2', 'GK_BodyBlock', 'GK_DropKick2', 'GK_Overhand', 'Penalty_B', 'Soccer_Pass', 'Strike', 'Strike_Run', 'Kick_Soccerball', 'Penalty_Kick', 'Throw_In', 'GK_Throw', 'GK_Drop_Kick', 'Header_Jump', 'Header_Stand', 'Soccer_Header',
  'Soccer_Tackle', 'Slide_Tackle', 'GK_Dive_Left', 'GK_Dive_Right', 'Goalkeeper_Diving_Save', 'GK_Block', 'GK_Catch_Stand', 'GK_Catch_Run', 'GK_Scoop', 'Goalkeeper_Catch']);

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

// ---------------------------------------------------------------- shared assets (loaded once)
let playerAsset = null;
function loadPlayer() {
  if (!playerAsset) playerAsset = Promise.all([
    new GLTFLoader().loadAsync('assets/player.glb'),
    fetch('assets/anims.json').then(r => r.ok ? r.json() : []).catch(() => []),
    // V16: second animation library (keeper saves, catches, headers, traps, tackles, falls, celebrations, referee)
    new GLTFLoader().loadAsync('assets/anims_v5.glb').then(x => x.animations).catch(e => { console.warn('anims_v5', e); return []; })
  ]).then(([g, extra, more]) => {
    const clips = {}; for (const a of g.animations) clips[a.name] = a;
    // V15: the bundled Walk is broken (the left foot never lands); slow moves are a jog blended with a still stance
    if (clips.Breathing_Idle) { clips.Trot_Base = clips.Breathing_Idle.clone(); clips.Trot_Base.name = 'Trot_Base'; }
    // extra Mixamo moves (pass, strike, strafes, jog backwards, fall, keeper kicks and throws, celebrations)
    for (const c of extra) { if (c.name === 'Walk') continue; try { const k = THREE.AnimationClip.parse(c); k.uuid = THREE.MathUtils.generateUUID(); clips[c.name] = k; }   /* V18: the JSON clips have no uuid and the mixer caches actions by uuid — without a fresh one every clip played as Soccer_Pass */ catch (e) { console.warn('animação', c.name, e); } }
    for (const c of more) clips[c.name] = c;
    trimClips(g.scene, clips);
    // V15: the body is "Player"; the hair styles are separate meshes (Hair_Short, Hair_Long, Hair_Curly) shown one per player
    let body = null; g.scene.traverse(o => { if (o.isMesh && (!body || o.name === 'Player')) body = o; });
    const bpos = body.geometry.attributes.position; let y0 = Infinity, y1 = -Infinity, xm = 0;
    for (let k = 0; k < bpos.count; k++) { const y = bpos.getY(k); if (y < y0) y0 = y; if (y > y1) y1 = y; xm = Math.max(xm, Math.abs(bpos.getX(k))); }
    const base = body.material;
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      // V14.4: bind-pose height of each vertex (0 = feet, 1 = top of the head) — tells socks, shorts, shirt and head apart
      const pos = o.geometry.attributes.position;
      const h = new Float32Array(pos.count); for (let k = 0; k < pos.count; k++) h[k] = (pos.getY(k) - y0) / (y1 - y0);
      o.geometry.setAttribute('aH', new THREE.BufferAttribute(h, 1));
      // distance from the body's centre line, sideways (hands are at the ends of the T-pose arms: gloves)
      const ax = new Float32Array(pos.count); for (let k = 0; k < pos.count; k++) ax[k] = Math.abs(pos.getX(k)) / xm;
      o.geometry.setAttribute('aX', new THREE.BufferAttribute(ax, 1));
    });
    const box = new THREE.Box3().setFromObject(body);
    return { scene: g.scene, clips, base, scale: 1.8 / (box.max.y - box.min.y) };
  });
  return playerAsset;
}
/**
 * V23: the clips carry a position and a scale for all 65 bones (195 tracks) that never change, and the legs' clips a
 * finger pose nobody sees: three quarters of the mixer's work. The still tracks go (the skeleton's own value is the
 * same) and the hands rest half closed, as they do in the idle clip.
 */
function trimClips(scene, clips) {
  const bones = {}; scene.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const FINGER = /Hand(Index|Middle|Ring|Pinky|Thumb)\d/, rest = clips.Breathing_Idle;
  for (const t of rest?.tracks || []) { const [b, k] = t.name.split('.'); if (k === 'quaternion' && FINGER.test(b) && bones[b]) bones[b].quaternion.fromArray(t.values, 0); }
  for (const n in clips) {
    const c = clips[n], legs = LEG_CLIPS.has(n) || n === 'Trot_Base' || n === 'Goalkeeper_Idle';
    c.tracks = c.tracks.filter(t => {
      const [b, k] = t.name.split('.'), bone = bones[b]; if (!bone) return true;
      if (k === 'quaternion') return !(legs && (FINGER.test(b) || /_End$/.test(b)));
      if (/Hips$/.test(b) && k === 'position') return true;
      const v = bone[k].toArray(), eps = k === 'scale' ? 1e-3 : 1e-2;                // (bone units are centimetres)
      return !t.values.every((x, i) => Math.abs(x - v[i % 3]) < eps * Math.max(1, Math.abs(v[i % 3])));
    });
  }
}
const kitCache = new Map();
/** Recolours the white kit of the model (low saturation, bright texels) with the club colour. */
function kitMaterial(base, hex) {
  const key = hex;
  if (kitCache.has(key)) return kitCache.get(key);
  const m = base.clone();
  const c = new THREE.Color(hex);
  m.onBeforeCompile = sh => {
    sh.uniforms.kitC = { value: c };
    sh.fragmentShader = 'uniform vec3 kitC;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 cc = diffuseColor.rgb; float mx = max(cc.r, max(cc.g, cc.b)), mn = min(cc.r, min(cc.g, cc.b));
        float wgt = smoothstep(.14, .04, mx - mn) * smoothstep(.22, .45, mx);
        diffuseColor.rgb = mix(cc, kitC * min(1., mx * 1.3), wgt); }`);
  };
  m.customProgramCacheKey = () => 'kit' + hex;
  kitCache.set(key, m);
  return m;
}

// V14.4: each player is unique — real shirt number on the back, shirt/shorts/socks colours, skin tone, hair colour.
// The model's texture atlas: the "7" on the back sits in NUM_RECT; the right half of the atlas is hair.
const NUM_RECT = new THREE.Vector4(250 / 1024, 700 / 1024, 66 / 1024, 132 / 1024); // name on top, number below
const SKIN = [1.0, 0.93, 0.84, 0.74, 0.62, 0.5, 0.4];          // multipliers of the texture's skin
const SKIN_W = [22, 20, 18, 14, 11, 9, 6];                        // how common each tone is
const HAIR = ['#1b1512', '#2c1d14', '#4a3020', '#6b4a2e', '#a07a4a', '#c9a45f', '#7a3a1f', '#9a9590'];
const HAIR_W = [26, 24, 16, 10, 6, 5, 3, 0];
const HAIR_STYLE_W = [14, 44, 22, 20];                           // rapado, curto, comprido, volumoso
const FACE_W = [44, 26, 18, 12];                                 // barbeado, barba de 3 dias, barba, bigode
const HAIR_MESH = ['', 'Hair_Short', 'Hair_Long', 'Hair_Curly'];
const BOOTS = ['#151515', '#151515', '#f2f2f2', '#d42a2a', '#1f5fd1', '#ff7a1a', '#c7c9cc', '#e7e23a', '#1d1d1d'];
const hash32 = str => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pickW = (r, w) => { const t = w.reduce((a, b) => a + b, 0); let x = r * t; for (let i = 0; i < w.length; i++) { x -= w[i]; if (x < 0) return i; } return 0; };
const luma = hex => { const v = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16); return (0.3 * (v >> 16 & 255) + 0.59 * (v >> 8 & 255) + 0.11 * (v & 255)) / 255; }; // perceived (sRGB) brightness
function numberTexture(n, name) {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
  const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const FONT = '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif';
  // surname above the number, squeezed to fit the shoulders
  const nm = String(name || '').toUpperCase().slice(0, 14);
  if (nm) { g.font = `700 30px ${FONT}`; const w = g.measureText(nm).width, k = Math.min(1, 116 / Math.max(1, w)); g.save(); g.translate(64, 30); g.scale(k, 1); g.fillText(nm, 0, 0); g.restore(); }
  const txt = String(n ?? '');
  g.font = `800 ${txt.length > 1 ? 150 : 168}px ${FONT}`;
  if (txt.length > 1) { g.save(); g.scale(0.78, 1); g.fillText(txt, 64 / 0.78, 158); g.restore(); } else g.fillText(txt, 64, 158);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.anisotropy = 4; return t;
}
function playerMaterial(base, kit) {
  const m = base.clone();
  const U = {
    shirtC: { value: new THREE.Color(kit.shirt) }, shortsC: { value: new THREE.Color(kit.shorts) }, socksC: { value: new THREE.Color(kit.socks) },
    numC: { value: new THREE.Color(luma(kit.shirt) > 0.5 ? '#141414' : '#f5f5f5') }, numOn: { value: kit.numbers === false ? 0 : 1 },
    numTex: { value: null }, numRect: { value: NUM_RECT }, skinMul: { value: 1 }, hairC: { value: new THREE.Color(HAIR[1]) },
    bootC: { value: new THREE.Color(BOOTS[0]) }, gloveC: { value: new THREE.Color(kit.gloves || '#000') }, gloves: { value: kit.gloves ? 1 : 0 },
    buzz: { value: 0 }, faceV: { value: 0 }
  };
  m.userData.look = U;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute float aH, aX;\nvarying float vH, vX;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vH = aH; vX = aX;');
    sh.fragmentShader = 'uniform vec3 shirtC, shortsC, socksC, numC, hairC, bootC, gloveC;\nuniform float skinMul, numOn, gloves, buzz, faceV;\nuniform vec4 numRect;\nuniform sampler2D numTex;\nvarying float vH, vX;\n' +
      sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 cc = diffuseColor.rgb; vec2 uv = vMapUv;
        float mx = max(cc.r, max(cc.g, cc.b)), mn = min(cc.r, min(cc.g, cc.b));
        if (uv.x > 0.5) {
          // hair: keep the strands' light and dark, change the colour
          float L = dot(cc, vec3(.3, .59, .11));
          diffuseColor.rgb = hairC * clamp(L * 3.4, 0.25, 1.5);
        } else {
          // kit: white, unsaturated texels below the neck (never the eyes)
          float kit = smoothstep(.14, .04, mx - mn) * smoothstep(.22, .45, mx) * (1. - step(.845, vH));
          vec3 kc = vH < .30 ? socksC : (vH < .535 ? shortsC : shirtC);
          vec2 nuv = (uv - numRect.xy) / numRect.zw;
          float inNum = step(0., nuv.x) * step(nuv.x, 1.) * step(0., nuv.y) * step(nuv.y, 1.) * step(.6, vH);
          kit = max(kit, inNum); mx = mix(mx, .82, inNum);             // erase the model's own "7"
          vec3 col = mix(cc, kc * min(1., mx * 1.3), kit);
          if (numOn > .5) col = mix(col, numC, inNum * texture2D(numTex, nuv).r);
          // skin: warm, saturated texels that are not kit
          float skin = step(cc.b + .015, cc.g) * step(cc.g, cc.r + .01) * smoothstep(.05, .14, mx - mn) * (1. - kit);
          col = mix(col, col * vec3(skinMul, skinMul * .965, skinMul * .93), skin);
          // V15 faces: stubble, beard or moustache on the lower face (in the hair colour)
          vec2 fq = (uv - vec2(.376, .19)) / vec2(.11, .085);
          float n1 = fract(sin(dot(floor(uv * 900.), vec2(12.9898, 78.233))) * 43758.5453);
          float lowFace = step(0., fq.y) * step(fq.y, 1.) * (1. - smoothstep(.75, 1., abs(fq.x)));
          float must = (1. - smoothstep(.0, .14, abs(fq.y - .06))) * (1. - smoothstep(.25, .38, abs(fq.x)));
          float bearded = faceV < .5 ? 0. : faceV < 1.5 ? lowFace * (.28 + .22 * n1) : faceV < 2.5 ? lowFace * (.62 + .25 * n1) : must * (.7 + .2 * n1);
          col = mix(col, hairC * (.5 + .7 * n1), bearded * skin);
          // V15 scalp: the painted dark top of the head takes the hair colour (buzz cut: short, with skin showing)
          float scalp = step(.955, vH) * (1. - smoothstep(.10, .2, mx)) * (1. - kit);
          col = mix(col, mix(hairC * (.7 + .5 * n1), vec3(.62, .48, .4) * skinMul, buzz * .45), scalp);
          // goalkeeper gloves: the hands at the end of the arms
          float hand = smoothstep(.775, .80, vX) * step(.7, vH) * gloves;
          col = mix(col, gloveC * (.55 + .6 * mx), hand);
          // boots: the feet keep their shading, in each player's boot colour
          float foot = (1. - smoothstep(.045, .06, vH)) * (1. - kit);
          col = mix(col, bootC * clamp(.35 + mx * 1.1, .2, 1.3), foot * .9);
          diffuseColor.rgb = col;
        }
      }`);
  };
  m.customProgramCacheKey = () => 'player-look-v2';
  return m;
}
/** Stable look of a player from his id: skin tone, hair colour, height and build. */
function lookOf(id) {
  const h = hash32(id || 'x'), r = k => ((h >>> (k * 5)) & 1023) / 1024;
  return { skin: SKIN[pickW(r(0), SKIN_W)], hair: HAIR[pickW(r(1), HAIR_W)], height: 0.965 + r(2) * 0.1, build: 0.96 + r(3) * 0.09, boots: BOOTS[Math.floor(r(4) * BOOTS.length) % BOOTS.length], style: pickW((hash32(id + '#hair') & 1023) / 1024, HAIR_STYLE_W), face: pickW((hash32(id + '#face') & 1023) / 1024, FACE_W) };
}
/** Shows only this player's hair style (0 = buzz cut: no hair mesh, the scalp is tinted in the shader). */
function setHair(model, lk, U) {
  model.traverse(o => { if (o.isMesh && o.name.startsWith('Hair_')) o.visible = o.name === HAIR_MESH[lk.style]; });
  if (U) { U.buzz.value = lk.style === 0 ? 1 : 0; U.faceV.value = lk.face; }
}

// ---------------------------------------------------------------- textures drawn on canvas
// V14.4 · grass: base colour with wear and crisp 12 cm lines (the mowing stripes are added in the shader, so
// they change with the camera like on TV), plus a tiling blade texture for close-ups
function pitchTexture(renderer, lowSpec) {
  const PX = lowSpec ? 12 : 24, M = 6; // pixels per metre, 6 m of grass around the lines
  const cw = (W + 2 * M) * PX, ch = (H + 2 * M) * PX;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d');
  const X = x => (x + M) * PX, Y = y => (y + M) * PX;
  g.fillStyle = '#3d8136'; g.fillRect(0, 0, cw, ch);
  // large soft patches of slightly different green (real pitches are never one flat colour)
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * cw, y = Math.random() * ch, r = (4 + Math.random() * 10) * PX;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); const lt = Math.random() < 0.5;
    gr.addColorStop(0, lt ? 'rgba(90,150,70,0.16)' : 'rgba(30,70,30,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // wear: worn, sandy grass where play concentrates (goal mouths, penalty spots, centre, linesmen's runs)
  const wear = (x, y, rx, ry, a) => {
    for (let k = 0; k < 26; k++) {
      const px = X(x + (Math.random() - 0.5) * rx * 1.6), py = Y(y + (Math.random() - 0.5) * ry * 1.6), r = (0.6 + Math.random() * 1.6) * PX;
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, `rgba(104,106,70,${a * 0.6 * (0.5 + Math.random() * 0.5)})`); gr.addColorStop(1, 'rgba(104,106,70,0)');
      g.fillStyle = gr; g.fillRect(px - r, py - r, 2 * r, 2 * r);
    }
  };
  for (const gx of [0, W]) { const d = gx ? -1 : 1; wear(gx + d * 2.2, H / 2, 3.5, 6, 0.55); wear(gx + d * 11, H / 2, 1.4, 1.4, 0.3); wear(gx + d * 5, H / 2, 4, 9, 0.18); }
  wear(W / 2, H / 2, 3, 3, 0.18);
  for (const [x0, y] of [[W * 0.25, -0.8], [W * 0.75, H + 0.8]]) for (let x = x0 - W * 0.22; x < x0 + W * 0.22; x += 6) wear(x, y, 5, 0.8, 0.22);
  // fine noise so the grass is not flat
  const img = g.getImageData(0, 0, cw, ch), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n * 0.8; d[i + 1] += n; d[i + 2] += n * 0.5; }
  g.putImageData(img, 0, 0);
  // lines: 12 cm wide, bright paint with a soft edge
  const paint = 'rgba(246,248,242,0.97)';
  const lines = (w, col) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'butt'; g.lineJoin = 'miter';
    g.strokeRect(X(0), Y(0), W * PX, H * PX);
    g.beginPath(); g.moveTo(X(W / 2), Y(0)); g.lineTo(X(W / 2), Y(H)); g.stroke();
    g.beginPath(); g.arc(X(W / 2), Y(H / 2), 9.15 * PX, 0, Math.PI * 2); g.stroke();
    for (const right of [false, true]) {
      const sx = right ? W - 16.5 : 0, gx = right ? W - 5.5 : 0;
      g.strokeRect(X(sx), Y(H / 2 - 20.16), 16.5 * PX, 40.32 * PX);
      g.strokeRect(X(gx), Y(H / 2 - 9.16), 5.5 * PX, 18.32 * PX);
      g.beginPath(); g.arc(X(right ? W - 11 : 11), Y(H / 2), 9.15 * PX, right ? Math.PI * 0.705 : -Math.PI * 0.295, right ? Math.PI * 1.295 : Math.PI * 0.295); g.stroke();
    }
    for (const [cx, cy, a0] of [[0, 0, 0], [W, 0, Math.PI / 2], [W, H, Math.PI], [0, H, -Math.PI / 2]]) { g.beginPath(); g.arc(X(cx), Y(cy), PX, a0, a0 + Math.PI / 2); g.stroke(); }
  };
  lines(0.12 * PX + 2, 'rgba(230,236,226,0.25)'); // soft edge
  lines(0.12 * PX, paint);
  const dot = (x, y, r) => { g.fillStyle = paint; g.beginPath(); g.arc(X(x), Y(y), r * PX, 0, Math.PI * 2); g.fill(); };
  dot(W / 2, H / 2, 0.15); dot(11, H / 2, 0.11); dot(W - 11, H / 2, 0.11);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  return { tex, size: [W + 2 * M, H + 2 * M] };
}
// tiling texture of grass blades (seen in close-ups), seamless
function bladeTexture(renderer) {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'); g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * S, y = Math.random() * S, len = 3 + Math.random() * 7, v = 90 + Math.random() * 90;
    g.strokeStyle = `rgba(${v},${v},${v},0.55)`; g.lineWidth = 1;
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(ang) * len, y + oy + Math.sin(ang) * len); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  return t;
}
/** Grass material: mowing stripes that flip with the viewing side (like on TV) + blade detail up close. */
function grassMaterial(map, blades, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ map, color: opts.color ?? 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.6 });
  m.onBeforeCompile = sh => {
    sh.uniforms.bladeMap = { value: blades };
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D bladeMap;\nvarying vec3 vWPos;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 c = diffuseColor.rgb;
        float isLine = smoothstep(0.42, 0.62, min(c.r, c.b));
        // mowing: 18 bands across the length of the pitch; which bands look light depends on where you look from
        float bw = ${(W / 18).toFixed(4)};
        float u = (vWPos.x + ${(W / 2).toFixed(2)}) / bw;
        float sgn = mod(floor(u), 2.0) * 2.0 - 1.0;
        vec3 V = normalize(cameraPosition - vWPos);
        float look = clamp(V.x * 1.6, -1.0, 1.0);
        float f = fract(u), soft = smoothstep(0.0, 0.035, f) * smoothstep(1.0, 0.965, f);
        float stripe = 1.0 + sgn * (0.075 + 0.085 * look) * mix(0.35, 1.0, soft);
        // blade detail: strongest close to the camera
        float dist = length(cameraPosition - vWPos);
        float det = texture2D(bladeMap, vWPos.xz * 0.55).r;
        float near = 1.0 - smoothstep(18.0, 70.0, dist);
        float detail = 1.0 + (det - 0.5) * mix(0.18, 0.55, near);
        // V16: a deeper, less glaring green (the owner found the pitch too bright)
        vec3 g = c * stripe * detail * 0.8; g = mix(vec3(dot(g, vec3(0.299, 0.587, 0.114))), g, 0.9);
        diffuseColor.rgb = mix(g, c * 0.92, isLine);
      }`);
  };
  m.customProgramCacheKey = () => 'grass-v2';
  return m;
}
function boardTexture(texts) {
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 64;
  const g = cv.getContext('2d');
  const cols = [['#13213a', '#ffb400'], ['#b8262b', '#ffffff'], ['#f2efe6', '#13213a'], ['#1b6b3a', '#f2efe6'], ['#202020', '#ffb400']];
  const n = texts.length, w = cv.width / n;
  texts.forEach((t, i) => {
    const [bg, fg] = cols[i % cols.length];
    g.fillStyle = bg; g.fillRect(i * w, 0, w, 64);
    g.fillStyle = fg; g.font = '800 40px "Barlow Condensed", Arial Narrow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t, i * w + w / 2, 34);
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  return tex;
}
/** Square goal-net mesh: one tile = one 12 cm hole. */
function netTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'); g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 5;
  g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
const NET_HOLE = 0.12;
/** A quad (4 corners) subdivided so the net can bulge when the ball hits it. */
function netQuad(a, b, c, d, segU, segV, mat) {
  const geo = new THREE.PlaneGeometry(1, 1, segU, segV), pos = geo.attributes.position, uv = geo.attributes.uv;
  const lenU = a.distanceTo(b), lenV = a.distanceTo(d);
  const p = new THREE.Vector3(), top = new THREE.Vector3(), bot = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5, v = pos.getY(i) + 0.5;
    top.lerpVectors(d, c, u); bot.lerpVectors(a, b, u); p.lerpVectors(bot, top, v);
    pos.setXYZ(i, p.x, p.y, p.z); uv.setXY(i, u * lenU / NET_HOLE, v * lenV / NET_HOLE);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); m.userData.rest = Float32Array.from(pos.array);
  return m;
}
function ballTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d'); g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#1a1a1a';
  for (let i = 0; i < 10; i++) { const x = (i * 53) % 256, y = 20 + (i * 37) % 90; g.beginPath(); for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; g.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13); } g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- stadium geometry
function buildStadium(scene, renderer, opts) {
  const night = !!opts.night;
  const sky = night ? 0x070c16 : 0x9cc1e4;
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, night ? 170 : 150, night ? 380 : 330);
  if (night) {
    // night sky: deep blue above, a warm haze near the horizon lit by the floodlights
    const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: {},
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = clamp(vP.y, 0.0, 1.0); vec3 top = vec3(0.012, 0.02, 0.05), mid = vec3(0.05, 0.07, 0.12), glow = vec3(0.32, 0.27, 0.2); vec3 c = mix(glow, mid, smoothstep(0.0, 0.12, h)); c = mix(c, top, smoothstep(0.12, 0.6, h)); gl_FragColor = vec4(c, 1.0); }' });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), skyMat); dome.renderOrder = -1; scene.add(dome);
  }
  const hemi = new THREE.HemisphereLight(night ? 0xc4d4ff : 0xeef4ff, night ? 0x24331c : 0x2c3a22, night ? 0.6 : 0.82); scene.add(hemi);
  if (night) {
    // fill light from the opposite stand: no side of the stadium falls into darkness
    const fill = new THREE.DirectionalLight(0xe6ecff, 0.7); fill.position.set(-20, 55, 60); scene.add(fill);
  }
  // key light (casts the sharp shadow): at night it stands for the main-stand floodlights
  const sun = new THREE.DirectionalLight(night ? 0xf4f6ff : 0xfff1dc, night ? 1.75 : 1.6);
  // V16: by day a low late-afternoon sun from behind the TV camera (left): long shadows away from the viewer and the
  // main stand's shadow lying across the near part of the pitch, like a real broadcast
  sun.position.set(night ? 18 : -48, night ? 70 : 52, night ? -48 : -78); sun.castShadow = true;
  sun.shadow.mapSize.set(opts.lowSpec ? 1024 : opts.gfx === 'alta' ? 4096 : 2048, opts.lowSpec ? 1024 : opts.gfx === 'alta' ? 4096 : 2048);
  Object.assign(sun.shadow.camera, night ? { left: -62, right: 62, top: 42, bottom: -42, near: 10, far: 200 } : { left: -78, right: 78, top: 58, bottom: -58, near: 10, far: 260 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun);

  // grass beyond the pitch and the pitch itself
  const blades = bladeTexture(renderer);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(190, 150), grassMaterial(null, blades, { color: 0x377232 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.02; apron.receiveShadow = true; scene.add(apron);
  const pt = pitchTexture(renderer, opts.lowSpec);
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(pt.size[0], pt.size[1]), grassMaterial(pt.tex, blades));
  pitch.rotation.x = -Math.PI / 2; pitch.receiveShadow = true; scene.add(pitch);

  // goals
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
  const net = new THREE.MeshBasicMaterial({ map: netTexture(), transparent: true, opacity: 0.9, alphaTest: 0.15, side: THREE.DoubleSide, depthWrite: false });
  const nets = [];
  for (const side of [-1, 1]) {
    const g = new THREE.Group(); g.position.x = side * W / 2; scene.add(g);
    const post = new THREE.CylinderGeometry(0.06, 0.06, GOAL_H, 12);
    for (const z of [-GOAL_W / 2, GOAL_W / 2]) { const m = new THREE.Mesh(post, white); m.position.set(0, GOAL_H / 2, z); m.castShadow = true; g.add(m); }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, GOAL_W + 0.12, 12), white); bar.rotation.x = Math.PI / 2; bar.position.y = GOAL_H; bar.castShadow = true; g.add(bar);
    // real goal shape: the roof of the net goes 1 m back, then the net slopes down to the ground 2 m behind the line
    const zl = -GOAL_W / 2, zr = GOAL_W / 2, d1 = side * 1.0, d2 = side * 2.0, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const back = netQuad(V(d2, 0, zl), V(d2, 0, zr), V(d1, GOAL_H, zr), V(d1, GOAL_H, zl), 18, 8, net); g.add(back);
    g.add(netQuad(V(0, GOAL_H, zl), V(0, GOAL_H, zr), V(d1, GOAL_H, zr), V(d1, GOAL_H, zl), 18, 3, net));
    for (const z of [zl, zr]) {
      // side net: a quad from the post to the back (top edge at crossbar height to 1 m, then down to the ground at 2 m)
      g.add(netQuad(V(0, 0, z), V(d2, 0, z), V(d1, GOAL_H, z), V(0, GOAL_H, z), 6, 8, net));
    }
    // rear frame: ground bar and the two stanchions that hold the net
    const thin = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.5 });
    const gb = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, GOAL_W, 6), thin); gb.rotation.x = Math.PI / 2; gb.position.set(d2, 0.03, 0); g.add(gb);
    for (const z of [zl, zr]) {
      const len = Math.hypot(1, GOAL_H), st = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), thin);
      st.position.set(side * 1.5, GOAL_H / 2, z); st.rotation.z = side * Math.atan2(1, GOAL_H); g.add(st);
      const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 6), thin); tb.rotation.z = Math.PI / 2; tb.position.set(side * 0.5, GOAL_H, z); g.add(tb);
    }
    nets.push({ side, x: side * W / 2, back });
  }
  // corner flags
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xffb400 });
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 6), white); pole.position.set(x * W / 2, 0.75, z * H / 2); scene.add(pole);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), flagMat); f.position.set(x * W / 2 + 0.2, 1.35, z * H / 2); scene.add(f);
  }
  // advertising boards (fictional sponsors)
  const boardMat = new THREE.MeshStandardMaterial({ map: boardTexture(opts.boards || ['RETROFOOT 98', 'CAFÉ GALO', 'TINTAS ROSA', 'BANCO MARÉ', 'PNEUS FAROL', 'RÁDIO CLUBE', 'GELADOS POLO', 'SUMOS SOL']), roughness: 0.6 });
  const board = (len, x, z, ry) => { const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.12), boardMat); m.position.set(x, 0.45, z); m.rotation.y = ry; m.castShadow = true; scene.add(m); };
  board(W + 6, 0, -H / 2 - 4, 0); board(W + 6, 0, H / 2 + 4, Math.PI);
  board(H - 14, -W / 2 - 4.5, 0, Math.PI / 2); board(H - 14, W / 2 + 4.5, 0, -Math.PI / 2);

  // V15: stands from the layout of the home club's stadium level (1 = small ground … 5 = national stadium). The
  // architecture (steps, roofs, walls, masts, the town around) is modelled in Blender and loaded as one GLB per
  // level; here the seats and the fans are put exactly on its steps. If the GLB cannot load, plain steps are built.
  const LV = levelOf(opts.level ?? 5), LAY = STADIUMS[LV];
  const crowd = [];
  const concrete = new THREE.MeshStandardMaterial({ color: night ? 0x6b7280 : 0xa9b0ba, roughness: 0.9 });
  const darker = new THREE.MeshStandardMaterial({ color: 0x353b46, roughness: 0.9 });
  const seatMats = [new THREE.MeshStandardMaterial({ color: opts.seatA || 0x274f9c }), new THREE.MeshStandardMaterial({ color: opts.seatB || 0xb8262b })];
  const seats = [];
  const fill = opts.crowd ?? 0.82;
  const standGroups = {};
  for (const st of LAY.stands) {
    const fr = standFrame(st), g = new THREE.Group(); g.position.set(fr.x, 0, fr.z); g.rotation.y = fr.ry; scene.add(g);
    standGroups[st.side] = g; g.userData.stand = st;
    const seatColour = st.side === 'N' || st.side === 'E' ? 0 : 1;
    for (const t of tiers(st)) {
      for (let r = 0; r < t.rows; r++) {
        const top = tierTop(t, r), z = tierZ(t, r);
        if (st.kind === 'seat') {
          for (let x = -st.len / 2 + 0.4; x < st.len / 2 - 0.3; x += 0.75) {
            if (isAisle(st, x)) continue;
            seats.push({ g, seat: seatColour, x, y: top, z: z + t.depth * 0.36 });
            if (Math.random() < fill * (opts.lowSpec ? 0.55 : 1)) crowd.push({ g, len: st.len, x, y: top + 0.6, z: z + t.depth * 0.4 });
          }
        } else {
          // standing terrace: fans packed a little closer, standing on the step
          for (let x = -st.len / 2 + 0.5; x < st.len / 2 - 0.4; x += 0.62) {
            if (isAisle(st, x)) continue;
            if (Math.random() < fill * 0.95 * (opts.lowSpec ? 0.55 : 1)) crowd.push({ g, len: st.len, x: x + (Math.random() - 0.5) * 0.2, y: top + 0.95, z: z + t.depth * (0.35 + Math.random() * 0.3) });
          }
        }
      }
    }
  }
  // plain steps (only if the Blender stadium did not load)
  const fallbackSteps = () => {
    for (const st of LAY.stands) {
      const g = standGroups[st.side];
      for (const t of tiers(st)) for (let r = 0; r < t.rows; r++) {
        const top = tierTop(t, r), m = new THREE.Mesh(new THREE.BoxGeometry(st.len, top, t.depth), r % 4 === 3 ? darker : concrete);
        m.position.set(0, top / 2, tierZ(t, r) + t.depth / 2); m.receiveShadow = true; g.add(m);
      }
    }
  };
  // the Blender model of this level
  const stadiumModel = new Promise(resolve => {
    new GLTFLoader().load(`assets/stadiums/stadium_${LV}.glb`, gltf => {
      const root = gltf.scene;
      root.traverse(o => {
        if (!o.isMesh) return;
        const n = o.material?.name || '';
        o.receiveShadow = true;
        o.castShadow = false;   // V16: the stands no longer throw a big shadow across the pitch (the owner preferred a clean picture)
        if (/RoofLight/.test(n)) {
          // the light strip under the roof: blazing at night, plain grey by day
          o.material = new THREE.MeshBasicMaterial({ color: night ? new THREE.Color(1.15, 1.13, 1.08) : new THREE.Color(0.85, 0.86, 0.9) });
        } else if (/Windows/.test(n) && night) {
          o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xffc27a); o.material.emissiveIntensity = 0.55;
        } else if (/SeatsCorner/.test(n)) {
          o.material = o.material.clone(); o.material.color = new THREE.Color(opts.seatA || 0x274f9c);
        } else if (night && !/Ground|Asphalt|Gravel|Tree|Trunk/.test(n)) {
          // at night the floodlights would make pale, slightly metallic concrete and roofs glow (and bloom over the
          // picture): darker and matt, like the old stands
          o.material = o.material.clone(); o.material.color.multiplyScalar(/Roof|Facade/.test(n) ? 0.45 : 0.6);
          o.material.metalness = Math.min(o.material.metalness, 0.1); o.material.roughness = Math.max(o.material.roughness, 0.8);
        }
      });
      scene.add(root); resolve(root);
    }, undefined, err => { console.warn('estádio', LV, err); fallbackSteps(); resolve(null); });
  });
  const stands = { main: standGroups.N, opp: standGroups.S };
  const standsRef = { away: standGroups.E || standGroups.S };
  {
    // every seat is a real seat (pan + back), one instanced mesh per colour
    const pan = new THREE.BoxGeometry(0.44, 0.06, 0.38); pan.translate(0, 0.03, 0.02);
    const sb = new THREE.BoxGeometry(0.44, 0.42, 0.05); sb.translate(0, 0.25, -0.18);
    const seatG = mergeGeometries([pan.toNonIndexed(), sb.toNonIndexed()]);
    for (const k of [0, 1]) {
      const list = seats.filter(x => x.seat === k); if (!list.length) continue;
      const SIM = new THREE.InstancedMesh(seatG, seatMats[k], list.length);
      const m4 = new THREE.Matrix4(), pv = new THREE.Vector3(), qq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
      list.forEach((x, i) => { x.g.updateMatrixWorld(true); pv.set(x.x, x.y, x.z).applyMatrix4(x.g.matrixWorld); qq.setFromEuler(new THREE.Euler(0, x.g.rotation.y + Math.PI, 0)); m4.compose(pv, qq, one); SIM.setMatrixAt(i, m4); });
      SIM.receiveShadow = true; scene.add(SIM);
    }
  }
  // crowd: one instanced mesh of little people. Arms, jumps and waves are animated on the graphics card,
  // so thousands of fans move for almost no cost: calm during play, arms up and jumping after a goal.
  // V14.4: proper little fans — rounded body, head with hair, sleeves and hands, trousers and shoes; skin, hair and
  // trouser colours vary per fan, the shirt takes the instance colour. Still one instanced mesh (one draw call).
  const part = (g, id, mat) => {
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    const n = g.attributes.position.count;
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(id), 1));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(new Float32Array(n).fill(mat), 1));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'aPart', 'aMat'].includes(k)) g.deleteAttribute(k);
    return g;
  };
  const cyl = (rt, rb, h, x, y, z, seg = 6) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, true); g.translate(x, y, z); return g; };
  const O = -0.55; // body origin (hips) relative to the seat point
  const SG = opts.lowSpec ? 5 : 8;  // fewer sides per body part on phones
  const torsoG = new THREE.CylinderGeometry(0.17, 0.14, 0.5, SG, 1, true); torsoG.scale(1, 1, 0.62); torsoG.translate(0, 0.72 + O, 0);
  const shoulders = new THREE.SphereGeometry(0.17, SG, opts.lowSpec ? 2 : 3, 0, Math.PI * 2, 0, Math.PI / 2); shoulders.scale(1, 0.35, 0.62); shoulders.translate(0, 0.96 + O, 0);
  const neckG = cyl(0.045, 0.05, 0.08, 0, 1.03 + O, 0, 5);
  const headG = new THREE.SphereGeometry(0.105, SG, opts.lowSpec ? 4 : 6); headG.scale(0.92, 1.08, 1); headG.translate(0, 1.16 + O, 0.005);
  const hairG = new THREE.SphereGeometry(0.112, SG, opts.lowSpec ? 3 : 4, 0, Math.PI * 2, 0, Math.PI * 0.55); hairG.scale(0.94, 1.05, 1.02); hairG.translate(0, 1.175 + O, -0.008);
  const legL = cyl(0.07, 0.06, 0.48, -0.08, 0.24 + O, 0, 5), legR = cyl(0.07, 0.06, 0.48, 0.08, 0.24 + O, 0, 5);
  const shoeL = new THREE.BoxGeometry(0.1, 0.06, 0.2); shoeL.translate(-0.08, 0.03 + O, 0.04); const shoeR = shoeL.clone(); shoeR.translate(0.16, 0, 0);
  // arms hang from the shoulders (pivot at ±0.2, 0.93): sleeve + bare forearm + hand
  const arm = side => [
    part(cyl(0.05, 0.045, 0.26, side * 0.205, 0.8 + O, 0), side < 0 ? 1 : 2, 0),
    part(cyl(0.042, 0.038, 0.22, side * 0.205, 0.57 + O, 0), side < 0 ? 1 : 2, 1),
    part((() => { const h = new THREE.SphereGeometry(0.045, 5, 3); h.translate(side * 0.205, 0.44 + O, 0); return h; })(), side < 0 ? 1 : 2, 1)
  ];
  const body = mergeGeometries([part(legL, 0, 2), part(legR, 0, 2), part(shoeL, 0, 3), part(shoeR, 0, 3), part(torsoG, 0, 0), part(shoulders, 0, 0), part(neckG, 0, 1), part(headG, 0, 1), part(hairG, 0, 4), ...arm(-1), ...arm(1)]);
  const crowdU = { uTime: { value: 0 }, uCheer: { value: 0 } };
  const cm = new THREE.MeshLambertMaterial();
  cm.onBeforeCompile = sh => {
    sh.uniforms.uTime = crowdU.uTime; sh.uniforms.uCheer = crowdU.uCheer;
    sh.vertexShader = 'attribute float aPart;\nattribute float aMat;\nuniform float uTime;\nuniform float uCheer;\nvarying float vMat;\nvarying float vRnd;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
      vMat = aMat; vRnd = ph;
      float ex = clamp(uCheer * (0.75 + 0.25 * ph) + step(0.95, ph) * 0.45, 0.0, 1.0);
      if (aPart > 0.5) {
        float side = aPart < 1.5 ? -1.0 : 1.0;
        vec3 piv = vec3(side * 0.205, 0.93 - 0.55, 0.0);
        vec3 q = transformed - piv;
        // calm: arms down, a little clapping; cheering: arms up and waving
        float a = mix(0.18 + 0.12 * sin(uTime * 1.3 + ph * 20.0) + step(0.7, ph) * 0.35 * max(0.0, sin(uTime * 6.0 + ph * 40.0)), 2.75 + 0.35 * sin(uTime * 11.0 + ph * 9.0 + side), ex);
        float c = cos(a), s = sin(a);
        q = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c);
        float b = side * ex * 0.35; float cb = cos(b), sb = sin(b);
        q = vec3(q.x * cb - q.y * sb, q.x * sb + q.y * cb, q.z);
        transformed = q + piv;
      }
      transformed.y += ex * max(0.0, sin(uTime * 9.0 + ph * 6.28)) * 0.3;
      transformed.x += sin(uTime * 0.8 + ph * 30.0) * 0.03;`);
    sh.fragmentShader = 'varying float vMat;\nvarying float vRnd;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float r1 = fract(vRnd * 7.31), r2 = fract(vRnd * 13.7), r3 = fract(vRnd * 29.3);
        vec3 skin = mix(vec3(0.93, 0.71, 0.56), vec3(0.32, 0.2, 0.13), r1 * r1);
        vec3 hair = mix(mix(vec3(0.04, 0.03, 0.025), vec3(0.28, 0.17, 0.08), r2), vec3(0.72, 0.6, 0.38), step(0.86, r2));
        vec3 pants = mix(vec3(0.06, 0.07, 0.1), mix(vec3(0.16, 0.22, 0.36), vec3(0.42, 0.4, 0.36), step(0.6, r3)), step(0.45, r3));
        if (vMat > 0.5 && vMat < 1.5) diffuseColor.rgb = skin;
        else if (vMat > 1.5 && vMat < 2.5) diffuseColor.rgb = pants;
        else if (vMat > 2.5 && vMat < 3.5) diffuseColor.rgb = mix(vec3(0.05), vec3(0.85), step(0.7, r1));
        else if (vMat > 3.5) diffuseColor.rgb = hair;
      }`);
  };
  const IM = new THREE.InstancedMesh(body, cm, crowd.length);
  IM.layers.set(3);
  const mtx = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
  const pal = [0xd93a2f, 0x2f6fd9, 0xf4f1e6, 0x222428, 0xf2b81d, 0x3ee08f, 0x7a3fb0, 0xff7a1a, 0x8c5a3c, 0xe8c39e, 0x9aa3ad, 0x14365e];
  const homeHex = new THREE.Color(opts.homeKit || '#d93a2f').getHex(), awayHex = new THREE.Color(opts.awayKit || '#2f6fd9').getHex();
  const base = [];
  crowd.forEach((c, i) => {
    c.g.updateMatrixWorld(true);
    v.set(c.x + (Math.random() - 0.5) * 0.2, c.y, c.z).applyMatrix4(c.g.matrixWorld);
    q.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.08, c.g.rotation.y + Math.PI + (Math.random() - 0.5) * 0.35, 0));
    const hs = 0.9 + Math.random() * 0.18;
    mtx.compose(v, q, s1.set(0.94 + Math.random() * 0.14, hs, 1)); IM.setMatrixAt(i, mtx); base.push(v.clone());
    // the away fans stand together in one corner of an end stand, like in real grounds
    const away = c.g === standsRef.away && (standGroups.E ? c.x > c.len * 0.05 : c.x > c.len * 0.22);
    const r = Math.random();
    IM.setColorAt(i, col.setHex(away ? (r < 0.78 ? awayHex : pal[(Math.random() * pal.length) | 0]) : (r < 0.55 ? homeHex : r < 0.6 ? awayHex : pal[(Math.random() * pal.length) | 0])));
  });
  scene.add(IM);
  // big flags waved in the stands (team colours), animated on the graphics card
  const flagU = { uTime: crowdU.uTime };
  const flagTex = (a, b) => { const c = document.createElement('canvas'); c.width = 128; c.height = 80; const g = c.getContext('2d'); g.fillStyle = a; g.fillRect(0, 0, 128, 80); g.fillStyle = b; for (let k = 0; k < 3; k++) g.fillRect(0, 10 + k * 26, 128, 10); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const flagGeo = new THREE.PlaneGeometry(3.6, 2.3, 14, 6); flagGeo.translate(1.8, 0, 0);
  const bannerMat = (a, b) => { const m = new THREE.MeshLambertMaterial({ map: flagTex(a, b), side: THREE.DoubleSide }); m.onBeforeCompile = sh => { sh.uniforms.uTime = flagU.uTime; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float k = position.x / 3.6; transformed.z += sin(position.x * 2.2 - uTime * 5.0 + modelMatrix[3][0] * 0.3) * 0.35 * k; transformed.y += sin(position.x * 1.7 - uTime * 3.7) * 0.12 * k;`); }; return m; };
  const homeFlag = bannerMat(opts.homeKit || '#d93a2f', '#f4f4f4'), awayFlag = bannerMat(opts.awayKit || '#2f6fd9', '#f4f4f4');
  const pole = new THREE.CylinderGeometry(0.03, 0.03, 3.4, 5), poleMat = new THREE.MeshLambertMaterial({ color: 0x777777 });
  const fx = [-40, -22, 6, 28, 44];
  for (const [g, list, mat] of [[stands.main, fx, homeFlag], [stands.opp, fx.map(x => -x * 0.9), homeFlag], [standsRef.away, standGroups.E ? [8, 20] : [30, 40], awayFlag]]) {
    if (!g) continue;
    const st = g.userData.stand, t = tiers(st)[0], row = Math.min(3, t.rows - 1);
    for (const x of list) {
      if (Math.abs(x) > st.len / 2 - 2) continue;
      const holder = new THREE.Group(); holder.position.set(x, tierTop(t, row) + 2.6, tierZ(t, row) + 0.5); g.add(holder);
      const pm = new THREE.Mesh(pole, poleMat); pm.position.y = -0.4; holder.add(pm);
      const f = new THREE.Mesh(flagGeo, mat); f.position.y = 0.6; f.rotation.y = Math.PI; holder.add(f);
    }
  }
  // ---- around the pitch: synthetic surround, players' tunnel, covered dugouts with the substitutes, TV cameras
  {
    const turf = new THREE.MeshStandardMaterial({ color: 0x2b5a2c, roughness: 1 });
    for (const [w, d, x, z] of [[W + 30, 6, 0, -H / 2 - 7], [W + 30, 6, 0, H / 2 + 7], [6, H + 20, -W / 2 - 7.5, 0], [6, H + 20, W / 2 + 7.5, 0]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), turf); m.rotation.x = -Math.PI / 2; m.position.set(x, -0.005, z); m.receiveShadow = true; scene.add(m);
    }
    // tunnel: an extendable canopy from the main stand to the pitch, at the halfway line
    const canvasMat = new THREE.MeshStandardMaterial({ color: 0x1d2836, roughness: 0.7, side: THREE.DoubleSide });
    const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 5.2, 14, 1, true, 0, Math.PI), canvasMat);
    const off = LAY.stands.find(q => q.side === 'N').off;
    tunnel.rotation.set(Math.PI / 2, 0, Math.PI / 2); tunnel.rotation.order = 'ZXY'; tunnel.position.set(0, 0.05, -H / 2 - off + 2.6); scene.add(tunnel);
    const tm = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.4), new THREE.MeshBasicMaterial({ color: 0x07090c })); tm.position.set(0, 1.2, -H / 2 - off + 0.2); scene.add(tm);
    // dugouts: curved clear roof, a bench of seats, the substitutes sitting in team colours
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xdfe8f2, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false });
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x20252c, roughness: 0.6 });
    const subs = [];
    for (const side of [-1, 1]) {
      const x0 = side * 11, z0 = -H / 2 - 2.6;
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 7, 16, 1, true, -Math.PI / 2, Math.PI), shellMat);
      shell.rotation.z = Math.PI / 2; shell.position.set(x0, 0.2, z0); scene.add(shell);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.5, 0.6), benchMat); bench.position.set(x0, 0.25, z0 - 0.6); scene.add(bench);
      for (let k = 0; k < 7; k++) subs.push({ x: x0 - 3 + k + (Math.random() - 0.5) * 0.15, z: z0 - 0.55, side: side < 0 ? 0 : 1 });
    }
    const SUB = new THREE.InstancedMesh(body, cm, subs.length);
    const m4 = new THREE.Matrix4(), pv = new THREE.Vector3(), qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)), sc = new THREE.Vector3(1.05, 0.82, 1.05);
    subs.forEach((u, i) => { m4.compose(pv.set(u.x, 0.95, u.z), qq, sc); SUB.setMatrixAt(i, m4); SUB.setColorAt(i, new THREE.Color(u.side ? (opts.awayKit || '#2f6fd9') : (opts.homeKit || '#d93a2f'))); });
    scene.add(SUB);
    // TV cameras on tripods with their operators: opposite touchline and behind both goals
    const camBody = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.5, metalness: 0.3 });
    const ops = [];
    for (const [x, z, ry] of [[0, H / 2 + 3, Math.PI], [-18, H / 2 + 3, Math.PI], [18, H / 2 + 3, Math.PI], [-W / 2 - 3, 9, Math.PI / 2], [W / 2 + 3, -9, -Math.PI / 2]]) {
      const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry; scene.add(c);
      for (let k = 0; k < 3; k++) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 4), camBody); const a = k * Math.PI * 2 / 3; leg.position.set(Math.cos(a) * 0.25, 0.65, Math.sin(a) * 0.25); leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); c.add(leg); }
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.55), camBody); box.position.set(0, 1.45, 0); c.add(box);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.45, 10), camBody); lens.rotation.x = Math.PI / 2; lens.position.set(0, 1.45, 0.48); c.add(lens);
      c.updateMatrixWorld(true); ops.push(new THREE.Vector3(0, 1.0, -0.55).applyMatrix4(c.matrixWorld).setY(0.95).toArray().concat([ry]));
    }
    const OPS = new THREE.InstancedMesh(body, cm, ops.length);
    ops.forEach((o, i) => { m4.compose(pv.set(o[0], o[1], o[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, o[3], 0)), new THREE.Vector3(1, 1, 1)); OPS.setMatrixAt(i, m4); OPS.setColorAt(i, new THREE.Color(0x1f232b)); });
    scene.add(OPS);
  }
  // floodlight towers
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.6, roughness: 0.4 });
  const lamp = new THREE.MeshBasicMaterial({ color: night ? 0xffffff : 0xf4f6ff });
  const towers = [];
  const haloTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,248,230,0.55)'); gr.addColorStop(1, 'rgba(255,240,210,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.5, roughness: 0.5 });
  const bulb = new THREE.MeshBasicMaterial({ color: night ? new THREE.Color(4, 3.9, 3.6) : new THREE.Color(0.95, 0.96, 1), toneMapped: !night });
  // V15: floodlights from the layout — lamp heads on the Blender masts (poles on small grounds, lattice towers on
  // bigger ones) or, on the national stadium, banks of lamps along the roof edge
  const lt = LAY.lights, heads = [];
  if (lt.type === 'roof') {
    for (const side of ['N', 'S']) {
      const st = LAY.stands.find(q => q.side === side), depth = standDepth(st), roofD = depth * 0.95 + 4, y = standTop(st) + 5.5 + Math.tan(0.07) * roofD - 1.3;
      const zf = (PITCH.H / 2 + st.off + depth + 0.4 - roofD) * (side === 'N' ? -1 : 1);
      for (const x of [-40, 40]) heads.push({ x, y, z: zf, w: 7, h: 1.6, rows: 2, cols: 8 });
    }
  } else {
    for (const [x, z] of lt.at) heads.push(lt.type === 'pole' ? { x, y: lt.h + 0.9, z, w: 2.8, h: 1.3, rows: 2, cols: 4 } : { x, y: lt.h + 2.6, z, w: 9, h: 4.6, rows: 4, cols: 6 });
  }
  for (const hd of heads) {
    const { x, y, z } = hd;
    towers.push(new THREE.Vector3(x, y, z));
    const head = new THREE.Group(); head.position.set(x, y, z); head.lookAt(0, 0, 0); scene.add(head);
    const back = new THREE.Mesh(new THREE.BoxGeometry(hd.w, hd.h, 0.5), frameMat); back.position.z = -0.3; head.add(back);
    const lampG = new THREE.CircleGeometry(Math.min(0.42, hd.h / hd.rows * 0.4), 16);
    for (let r = 0; r < hd.rows; r++) for (let c = 0; c < hd.cols; c++) {
      const m = new THREE.Mesh(lampG, bulb); m.position.set(-hd.w / 2 + hd.w / hd.cols * (c + 0.5), -hd.h / 2 + hd.h / hd.rows * (r + 0.5), 0.01); head.add(m);
    }
    if (night) {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0xfff4dd, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      const small = hd.w < 4;
      halo.material.opacity = small ? 0.3 : 0.5;
      halo.scale.set(small ? 4.8 : hd.w * 2.4, small ? 4 : hd.h * 3.2 + 3, 1); halo.position.set(x, y, z);
      halo.layers.set(2);   // glows live on layer 2: the ambient-occlusion pass does not see them (no dark box around)
      scene.add(halo);
    }
  }
  if (night) {
    // at most four real spotlights (the GPU cost grows with each): the four heads nearest the corners
    const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => heads.slice().sort((p, q) => Math.hypot(p.x - a * 80, p.z - b * 60) - Math.hypot(q.x - a * 80, q.z - b * 60))[0]);
    for (const hd of new Set(corners)) {
      // the old towers stood ~100 m from the centre spot at 1700: nearer, lower lamps get weaker so the pitch is lit the same
      const dist = Math.hypot(hd.x, hd.y, hd.z), k = Math.min(1, Math.pow(dist / 102, 2));
      const l = new THREE.SpotLight(0xfff8ee, 1700 * 0.82 * k * (heads.length > 4 ? 0.85 : 1), 280, 0.95, 0.65, 1.2);
      l.position.set(hd.x * 0.97, hd.y - 1, hd.z * 0.96); l.target.position.set(-Math.sign(hd.x) * 8, 0, -Math.sign(hd.z || 1) * 6); scene.add(l); scene.add(l.target);
    }
  }
  const sb = document.createElement('canvas'); sb.width = 512; sb.height = 160;
  const sbt = new THREE.CanvasTexture(sb); sbt.colorSpace = THREE.SRGBColorSpace;
  const sbm = new THREE.Mesh(new THREE.PlaneGeometry(18, 5.6), new THREE.MeshBasicMaterial({ map: sbt }));
  {
    const bd = LAY.board, E = LAY.stands.find(q => q.side === 'E');
    const bx = E ? W / 2 + E.off + standDepth(E) + (bd?.screen ? -standDepth(E) * 0.4 : 3) : W / 2 + 30;
    const by = bd ? (bd.screen ? standTop(E) + 4.5 : Math.max(bd.h, (E ? standTop(E) : 0) + 6)) : 0;
    const sc = (bd?.w || 18) / 18;
    sbm.scale.setScalar(sc); sbm.position.set(bx, by, 0); sbm.rotation.y = -Math.PI / 2; sbm.visible = !!bd; scene.add(sbm);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6.4 * sc, 19 * sc), darker); frame.position.set(bx + 0.4, by, 0); frame.visible = !!bd; scene.add(frame);
    if (bd && !bd.screen) for (const zz of [-6 * sc, 6 * sc]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, by, 0.5), darker); leg.position.set(bx + 0.6, by / 2 - 3 * sc, zz); scene.add(leg); }
  }
  const drawBoard = (a, b, hg, ag, clock) => {
    const c = sb.getContext('2d');
    c.fillStyle = '#05080d'; c.fillRect(0, 0, 512, 160);
    c.font = '700 34px "Barlow Condensed", Arial Narrow, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffb400';
    c.fillText(clock || "RETROFOOT '98", 256, 40);
    c.font = '800 58px "Barlow Condensed", Arial Narrow, sans-serif'; c.fillStyle = '#f2efe6';
    c.fillText(`${a}  ${hg} – ${ag}  ${b}`, 256, 118);
    sbt.needsUpdate = true;
  };
  drawBoard('CASA', 'FORA', 0, 0, '');
  return { crowd: { IM, uniforms: crowdU }, drawBoard, sun, nets, towers, model: stadiumModel, level: LV };
}

// ---------------------------------------------------------------- the 3D view
/**
 * createStadium3D(container, opts)
 *   opts.colors {home:[main,trim], away:[main,trim]}, opts.names [home, away], opts.short [ABC, DEF]
 *   opts.demo → players warm up (main menu background), no frames needed
 *   opts.onFrame(info) called every rendered frame with {clock, hg, ag, owner, playhead}
 */
export function createStadium3D(container, opts = {}) {
  // only phones get the cheaper settings: on a PC the image is rendered at full screen resolution, with anti-aliasing
  const lowSpec = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  // V14.4: graphics quality — alta (ambient occlusion + glow), media (glow), baixa (none); phones start on baixa
  let gfx = 'alta'; try { gfx = localStorage.getItem('rf14-gfx') || (lowSpec ? 'baixa' : 'alta'); } catch { gfx = lowSpec ? 'baixa' : 'alta'; }
  if (!['alta', 'media', 'baixa'].includes(gfx)) gfx = 'alta';
  opts = { ...opts, night: opts.night ?? true, gfx };
  const renderer = new THREE.WebGLRenderer({ antialias: gfx !== 'baixa', powerPreference: 'high-performance' });
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(gfx === 'baixa' ? 1 : Math.min(Math.max(window.devicePixelRatio || 1, lowSpec ? 1 : 1.25), lowSpec ? 1.5 : 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = gfx === 'baixa' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  // phones drop the GPU context when the app goes to the background: fall back instead of a black picture
  renderer.domElement.addEventListener('webglcontextlost', ev => { ev.preventDefault(); if (st?.alive) opts.onContextLost?.(); });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = opts.night ? 0.98 : 0.95;   // V16: a little less glare on the grass
  renderer.domElement.className = 'rf3d-canvas';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.5, 600);
  const colors = opts.colors || { home: ['#d93a2f', '#ffffff'], away: ['#2f6fd9', '#ffffff'] };
  const stadium = buildStadium(scene, renderer, { ...opts, lowSpec, homeKit: colors.home[0], awayKit: colors.away[0] });
  window.__rf3dDebug = () => ({ st, ball, CONTACT, ACT_CONTACT, play, oneShot, composer, renderer, camera, scene, size: renderer.getSize(new THREE.Vector2()), pr: renderer.getPixelRatio(), rt: composer ? [composer.renderTarget1.width, composer.renderTarget1.height] : null, canvas: [renderer.domElement.width, renderer.domElement.height] });
  // post-processing: TV-style picture (contact shadows, floodlight glow, broadcast colour)
  let composer = null, gtao = null, aoCam = null;
  camera.layers.enable(2); camera.layers.enable(3);
  if (gfx !== 'baixa') {
    // high-precision picture with anti-aliasing when the graphics card supports it (falls back gracefully)
    const gl = renderer.getContext(), ext = n => !!gl.getExtension(n);
    const half = ext('EXT_color_buffer_half_float') || ext('EXT_color_buffer_float');
    const rt = new THREE.WebGLRenderTarget(16, 16, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: half ? 4 : 0 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    // safety: no pixel brighter than the floodlights and no invalid value (they would spread as black blocks in the glow)
    composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec3 v = c.rgb; if (any(isnan(v)) || any(isinf(v))) v = vec3(0.0); gl_FragColor = vec4(clamp(v, 0.0, 24.0), c.a); }' }));
    if (gfx === 'alta' && half) {
      aoCam = camera.clone(); aoCam.layers.set(0);
      gtao = new GTAOPass(scene, aoCam, 16, 16);
      gtao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      gtao.blendIntensity = 0.85;
      composer.addPass(gtao);
    }
    let POST = window.__rfPost || 'bgo'; try { POST = localStorage.getItem('rf14-post') || POST; } catch { /* ignore */ } // test hook: which passes (b bloom, g grade, o output)
    if (POST.includes('b') && half) composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), opts.night ? 0.3 : 0.16, 0.5, opts.night ? 0.95 : 0.98));
    if (POST.includes('g')) composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uSat: { value: 1.1 }, uCon: { value: 1.08 }, uVig: { value: 0.22 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uCon, uVig; varying vec2 vUv;
        void main(){ vec4 c = texture2D(tDiffuse, vUv); vec3 col = c.rgb; float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, uSat); col = max(vec3(0.0), (col - 0.18) * uCon + 0.18);
          float d = distance(vUv, vec2(0.5)); col *= mix(1.0, 1.0 - uVig, smoothstep(0.42, 0.85, d));
          gl_FragColor = vec4(col, c.a); }`
    }));
    if (POST.includes('o')) composer.addPass(new OutputPass());
  }

  const st = {
    frames: [], roster: [], moments: [], acts: [], hasActs: false, actDone: new Set(), hz: 15, playhead: null, alive: true, last: performance.now(), phase: 'first',
    players: [], officials: [], dived: new Set(), ball: null, ready: false, cam: opts.camera || 'tv', camPos: new THREE.Vector3(0, 19, -H / 2 - 25), camLook: new THREE.Vector3(0, 0, 0), camSnap: false,
    lastOwner: -1, prevBall: null, prevBallV: new THREE.Vector3(), lastScore: null, cheer: 0, shownMoment: new Set(),
    names: opts.names || ['Casa', 'Fora'], short: opts.short || ['CAS', 'FOR'], fps: 0, fpsAcc: 0, fpsN: 0, paused: false, free: false
  };
  const DELAY = 2.2; // buffer: lets the view slow down around shots and still catch up
  const TVC = tvCamera(stadium.level);   // V15: the TV gantry of this stadium

  // night matches: every player casts four faint shadows, one from each floodlight tower (one instanced mesh, cheap)
  let multiShadow = null;
  if (opts.night && stadium.towers?.length) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(32, 64, 24, 62, 0, 0, Math.PI * 2); g.fill();
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -0.5); // grows from the feet away from the light
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.2, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 });
    multiShadow = new THREE.InstancedMesh(geo, mat, 31 * stadium.towers.length); multiShadow.count = 0; multiShadow.frustumCulled = false; multiShadow.renderOrder = 1; scene.add(multiShadow);
  }
  const shM = new THREE.Matrix4(), shQ = new THREE.Quaternion(), shS = new THREE.Vector3(), shP = new THREE.Vector3(), shUp = new THREE.Vector3(0, 1, 0);
  function updateShadows() {
    if (!multiShadow) return;
    let n = 0;
    const each = h => {
      if (!h.visible) return;
      for (const t of stadium.towers) {
        const dx = h.position.x - t.x, dz = h.position.z - t.z, d = Math.hypot(dx, dz) || 1;
        const len = clamp(1.85 * d / (t.y - 1.85), 1.2, 6);
        shQ.setFromAxisAngle(shUp, Math.atan2(-dx, -dz));
        shM.compose(shP.set(h.position.x, 0.025, h.position.z), shQ, shS.set(0.75, 1, len));
        multiShadow.setMatrixAt(n++, shM);
      }
    };
    for (const p of st.players) each(p.holder);
    for (const o of st.officials) each(o.holder);
    for (const o of st.leavers || []) each(o.holder);
    multiShadow.count = n; multiShadow.instanceMatrix.needsUpdate = true;
  }

  // ball + shadow blob
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45 }));
  ball.castShadow = true; scene.add(ball);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.18, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; scene.add(blob);
  st.ball = ball;
  const stray = ball.clone(), fresh = ball.clone(); stray.visible = fresh.visible = false; scene.add(stray, fresh);   // V23: the ball left behind when a new one comes into play, and that one (anim3d/ball.js)
  const scene3 = {};   // V23: the goal scene (anim3d/celebrate.js)
  const ballDraw = { onScreen: v => { const q = tmp2.copy(v).project(camera); return Math.abs(q.x) < 1.03 && Math.abs(q.y) < 1.03 && q.z < 1; } };
  // amber ring under the player with the ball (helps to follow the play from the TV camera)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color: 0xffb400, transparent: true, opacity: 0.85, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; ring.visible = false; scene.add(ring);

  // players
  const playersReady = loadPlayer().then(asset => {
    if (!st.alive) return;
    // shorts: the club's second colour when it reads well against the shirt, otherwise a darker shirt colour
    const kitOf = c => { const a = new THREE.Color(c[0]), b = new THREE.Color(c[1] || c[0]); const far = Math.abs(luma(c[0]) - luma(c[1] || c[0])) > 0.18 || a.distanceTo?.(b) > 0.5;
      return { shirt: c[0], shorts: far ? (c[1] || c[0]) : '#' + a.clone().multiplyScalar(0.55).getHexString(), socks: c[0] }; };
    const kits = [kitOf(colors.home), kitOf(colors.away)], worn = [colors.home[0], colors.away[0]];
    // V24: the referee and the two keepers each in a colour nobody else on the pitch wears (first choice first): a yellow
    // referee looked just like a yellow keeper, and a keeper in green like the ten men of a green side
    const rgb = h => { const v = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
    const apart = (a, b) => { const p = rgb(a), q = rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
    const freeColour = list => { const gap = c => Math.min(...worn.map(w => apart(c, w))), c = list.find(h => gap(h) > 100) || list.slice().sort((a, b) => gap(b) - gap(a))[0]; worn.push(c); return c; };
    const refHex = freeColour(['#161616', '#f0c419', '#e0559a', '#4fc3e8']);
    const gkKits = [['#e9d23a', '#f07f1e', '#8e44c9', '#2bb673'], ['#2bb673', '#8e44c9', '#f07f1e', '#4fc3e8']].map(l => { const c = freeColour(l); return { shirt: c, shorts: '#1d1d1d', socks: c, gloves: '#f4f4f4' }; });
    const makeMan = (i, side, gk) => {
      const model = cloneSkinned(asset.scene);
      model.scale.setScalar(asset.scale);
      const mat = playerMaterial(asset.base, gk ? gkKits[side] : kits[side]);
      model.traverse(o => { if (o.isMesh) { o.material = mat; o.castShadow = true; o.frustumCulled = false; } });
      const holder = new THREE.Group(); holder.add(model); scene.add(holder);
      const mixer = new THREE.AnimationMixer(model);
      const A = {}; for (const n in asset.clips) A[n] = mixer.clipAction(asset.clips[n]);
      if (A.Trot_Base) { A.Trot_Base.play(); A.Trot_Base.timeScale = 0; A.Trot_Base.setEffectiveWeight(0); }
      for (const n of ONE_SHOTS) if (A[n]) { A[n].setLoop(THREE.LoopOnce, 1); A[n].clampWhenFinished = true; }
      const idle = gk ? 'Goalkeeper_Idle' : 'Breathing_Idle';
      A[idle].play(); mixer.update(Math.random() * 3);
      const pl = { i, side, gk, holder, model, mat, baseScale: asset.scale, lookKey: '', mixer, A, cur: idle, busy: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), seen: false, yaw: side ? -Math.PI / 2 : Math.PI / 2, demo: null };
      if (!gk) { A[idle].stop(); initLegs(THREE, pl); }
      return pl;
    };
    for (let i = 0; i < 22; i++) st.players.push(makeMan(i, i < 11 ? 0 : 1, i === 0 || i === 11));
    st.makeMan = makeMan;
    // officials: referee and two assistant referees (black kit, another colour if a team already plays in a dark one)
    if (!opts.demo) {
      const refKit = { shirt: refHex, shorts: '#141414', socks: refHex, numbers: false };
      const flagMats = [new THREE.MeshBasicMaterial({ color: 0xffd400, side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ color: 0xe02020, side: THREE.DoubleSide })];
      ['ref', 'ar1', 'ar2'].forEach((role, k) => {
        const model = cloneSkinned(asset.scene);
        model.scale.setScalar(asset.scale);
        const refMat = playerMaterial(asset.base, refKit), lk = lookOf(role + (opts.names || []).join());
        refMat.userData.look.skinMul.value = lk.skin; refMat.userData.look.hairC.value.set(lk.hair); refMat.userData.look.bootC.value.set('#151515');
        model.scale.set(asset.scale * lk.build, asset.scale * lk.height, asset.scale * lk.build);
        model.traverse(o => { if (o.isMesh) { o.material = refMat; o.castShadow = true; o.frustumCulled = false; } });
        setHair(model, { ...lk, face: role === 'ref' ? lk.face : 0 }, refMat.userData.look);
        const holder = new THREE.Group(); holder.add(model); scene.add(holder);
        if (role !== 'ref') { // the flag, held at the side
          const flag = new THREE.Group();
          const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), new THREE.MeshBasicMaterial({ color: 0x222222 }));
          stick.position.y = 0.3; flag.add(stick);
          const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.3), flagMats[0]); cloth.position.set(0.19, 0.45, 0); flag.add(cloth);
          const half = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.15), flagMats[1]); half.position.set(0.095, 0.525, 0.002); flag.add(half);
          flag.position.set(0.32, 0.75, 0.08); holder.add(flag); holder.userData.flag = flag;
        }
        const mixer = new THREE.AnimationMixer(model);
        const A = {}; for (const n in asset.clips) A[n] = mixer.clipAction(asset.clips[n]);
        if (A.Trot_Base) { A.Trot_Base.play(); A.Trot_Base.timeScale = 0; A.Trot_Base.setEffectiveWeight(0); }
        A.Breathing_Idle.play(); mixer.update(0);
        const z0 = role === 'ar1' ? -H / 2 - 1.2 : role === 'ar2' ? H / 2 + 1.2 : 8;
        holder.position.set(role === 'ar1' ? 10 : role === 'ar2' ? -10 : -6, 0, z0);
        let card = null;
        const hand = role === 'ref' ? model.getObjectByName('mixamorig5RightHand') : null;
        if (hand) { card = new THREE.Mesh(new THREE.PlaneGeometry(7, 10), new THREE.MeshBasicMaterial({ color: 0xffd400, side: THREE.DoubleSide })); card.position.set(0, 12, 3); card.visible = false; hand.add(card); }
        const o = { role, i: 23 + k, holder, model, baseScale: asset.scale, mixer, A, cur: 'Breathing_Idle', pos: holder.position, vel: new THREE.Vector3(), yaw: 0, flagUp: 0, busy: 0, card };
        A.Breathing_Idle.stop(); initLegs(THREE, o); o.legs.ready = 0.2;   // V24: on the players' legs (anim3d/legs.js)
        st.officials.push(o);
      });
    }
    st.ready = true;
    applyLooks();
    if (opts.demo) setupDemo();
  }).catch(e => { console.warn('3D: modelo dos jogadores indisponível', e); st.failed = true; opts.onError?.(e); });

  // V15: measured stride of each moving animation, in m/s at timeScale 1 for a 1.8 m (5 ft 11 in) player, and where
  // the left foot lands in each run cycle ([cycles in the clip, phase]) so a switch continues the same step
  const STRIDE = { Walk2: 1.48, Jog_Forward: 2.36, Run: 3.8, Dribble: 2.45, Sprint: 5.28, Jog_Backward: 1.97, Strafe_Left: 4.05, Strafe_Right: 4.05,   // V22: Run, Dribble, Strafe_Walk_R, Jog_Diag_FR measured again (stance foot against the hips)
    Strafe_Walk_L: 1.56, Strafe_Walk_R: 1.6, Jog_Diag_FL: 2.41, Jog_Diag_FR: 2.55, Jog_Diag_BL: 2.23, Jog_Diag_BR: 2.05,
    GK_Step_Left: 1.82, GK_Step_Right: 1.82, GK_Side_A: 1.38, GK_Side_B: 1.57 };
  const GAIT = { Walk2: [1, 0.22], Jog_Forward: [1, 0.24], Run: [1, 0.32], Dribble: [2, 0.26], Sprint: [1, 0.23] };
  const strideOf = (p, name) => STRIDE[name] * (p.model.scale.y / p.baseScale);
  // V23: outfield players: every moving or standing clip is part of one mix (anim3d/legs.js); here it only fades out and
  // in around the single moves (kicks, tackles, falls, celebrations). A name from the mix means "back on his legs".
  function playOutfield(p, name, fade) {
    const legs = p.cur === null || LEG_CLIPS.has(p.cur);
    if (isLegs(name)) {
      if (!legs) { p.A[p.cur].fadeOut(Math.max(fade, 0.01)); fadeLegs(p, 1, fade); }
      p.cur = LEG_CLIPS.has(name) ? name : legs && p.cur || 'Breathing_Idle';
      return;
    }
    const next = p.A[name], over = OVER_LEGS.has(name);
    if (over) startOver(next, name, fade); else { next.reset(); next.setEffectiveWeight(1); next.play(); next.fadeIn(Math.max(fade, 0.01)); }
    if (!legs) p.A[p.cur].fadeOut(fade);
    if (p.legs.to !== (over ? 1 : 0)) fadeLegs(p, over ? 1 : 0, fade);
    p.cur = name;
  }
  function play(p, name, fade = 0.22) {
    if (p.cur === name || !p.A[name]) return;
    if (p.legs) return playOutfield(p, name, fade);
    const next = p.A[name]; next.reset(); next.setEffectiveWeight(1); next.play();
    // V21: every idle used to start at its first frame, so players who stopped together breathed and shifted their
    // weight in unison — each one comes in at his own point of the loop, at his own pace
    if (name === 'Breathing_Idle') { p.idleN = (p.idleN || 0) + 1; next.time = ((p.i * 0.618 + p.idleN * 0.283) % 1) * next.getClip().duration; next.timeScale = 0.85 + (p.i * 7 % 10) * 0.03; }
    const g0 = GAIT[p.cur], g1 = GAIT[name];
    if (g0 && g1) {
      const a = p.A[p.cur], d0 = a.getClip().duration, d1 = next.getClip().duration;
      const ph = (((a.time / d0) * g0[0] - g0[1]) % 1 + 1) % 1;
      next.time = (((ph + g1[1]) % 1) / g1[0]) * d1;
      fade = Math.min(fade, 0.18);
    }
    const old = p.A[p.cur];
    if (fade <= 0) { if (old) old.stop(); }                      // V22: a cut (the end of a turn clip, see locomotion)
    else if (old) old.crossFadeTo(next, fade, false); else next.fadeIn(fade);
    p.cur = name;
  }
  function oneShot(p, name, dur) {
    if (!p || !p.A[name]) return false;
    if (p.cur === name) { const c = p.A[name]; if (OVER_LEGS.has(name)) startOver(c, name, 0.1); else { c.reset(); c.paused = false; c.enabled = true; c.setEffectiveWeight(1); c.play(); } }   // V18: same move again (e.g. two kicks in a row)
    else {
      play(p, name, 0.1);
    }
    const a = p.A[name]; a.time = Math.max(0, (CONTACT[name] || 0) - 0.1); p.lock = null;
    // quicker moves when the game runs fast (never slower than real time)
    a.timeScale = clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2);
    p.busy = (dur ?? a.getClip().duration * 0.9) / a.timeScale;
    return true;
  }

  // each player gets his own number, skin, hair and size (re-applied when a substitute comes on)
  function applyLooks() {
    st.players.forEach((p, i) => {
      const r = st.roster?.[i], key = r ? `${r.id}:${r.n}:${r.nm}` : `i${i}`;
      if (!p.mat || p.lookKey === key) return;
      if (p.look && r && p.look.id !== r.id && !subAhead(p, r)) return;   // V23: a substitution: he changes when the picture gets there
      dress(p, r, i, key);
    });
  }
  function dress(p, r, i, key) {
    p.lookKey = key; p.look = r; p.subAt = null;
    const lk = lookOf(r?.id || `${opts.names?.[p.side] || ''}#${i}`), U = p.mat.userData.look;
    U.numTex.value?.dispose(); U.numTex.value = numberTexture(r?.n ?? (p.gk ? 1 : (i % 11) + 1), r?.nm);
    U.skinMul.value = lk.skin; U.hairC.value.set(lk.hair); U.bootC.value.set(lk.boots);
    setHair(p.model, lk, U);
    p.model.scale.set(p.baseScale * lk.build, p.baseScale * lk.height, p.baseScale * lk.build);
  }
  // V23: substitutions. The engine swaps the man in one tick (the new one stands at the halfway line, on the touchline):
  // the one who comes off is a spare figure from then on, who jogs to the nearest touchline and is gone behind it. The
  // roster arrives a few ticks away from the swap itself, so the swap is looked for in the frames.
  const leavers = st.leavers = [];
  function subAhead(p, r) {
    if (st.playhead == null || !p.seen || !p.holder.visible || p.gk !== (r.pos === 'G')) return true;
    const kx = IDX0 + 2 * p.i, ky = kx + 1, fs = st.frames;
    for (let k = fs.length - 1; k > 0; k--) {
      const f0 = fs[k - 1], f1 = fs[k]; if (f1[0] < st.playhead - 40) break;
      if (f0[kx] <= -90 || Math.abs(f1[ky] + 10) > 12 || Math.abs(Math.abs(f1[kx] - W * 5) - 30) > 14 || Math.hypot(f1[kx] - f0[kx], f1[ky] - f0[ky]) < 15) continue;
      f1.brk |= 1 << p.i; p.subAt = { t: f1[0], x: toX(f0[kx] / 10), z: toZ(f0[ky] / 10) }; return false;
    }
    return true;                                                         // at half-time: nobody sees it
  }
  function stepSubs(dt) {
    const rate = Math.max(0.3, (st.hz / 10) * (st.slow || 1));
    for (const p of st.players) {
      if (!p.subAt || st.playhead < p.subAt.t) continue;
      const s = p.subAt, r = st.roster[p.i], old = p.look;
      const near = Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < 4, o = st.rp || st.paused || st.free ? null : leavers.find(q => !q.holder.visible && q.side === p.side && q.gk === p.gk) || (leavers.length < 6 && st.makeMan ? leavers[leavers.push(st.makeMan(99, p.side, p.gk)) - 1] : null);
      if (o) {
        dress(o, old, p.i, 'off'); o.holder.visible = true; o.pos.set(near ? p.pos.x : s.x, 0, near ? p.pos.z : s.z); o.yaw = p.yaw; o.vel.copy(p.vel); o.pace = p.vel.length() / rate; o.busy = 0;
        o.exit = (o.pos.z < 0 ? -1 : 1) * (H / 2 + 3); o.holder.position.copy(o.pos); o.holder.rotation.y = o.yaw;
      }
      dress(p, r, p.i, `${r.id}:${r.n}:${r.nm}`); resetPlayer(p);
    }
    for (const o of leavers) {
      if (!o.holder.visible) continue;
      const dz = o.exit - o.pos.z; if (Math.abs(dz) < 0.15 || st.rp) { o.holder.visible = false; continue; }
      o.pace += clamp(3.6 - o.pace, -6 * dt * rate, 3 * dt * rate);
      o.vel.lerp(tmp3.set(0, 0, Math.sign(dz) * o.pace * rate), Math.min(1, dt * 6));
      o.pos.addScaledVector(o.vel, dt); if ((o.exit - o.pos.z) * dz < 0) o.pos.z = o.exit; o.holder.position.copy(o.pos);
      o.scene = o; locomotion(o, o.vel.length(), dt, null);          // (scene: no moves of his position any more)
      if (o.legs) { freeFeet(o); o.mixer.update(dt); plantFeet(THREE, o, dt); } else o.mixer.update(dt);
    }
  }

  // ---------------------------------------------------------------- frames from the server
  function push(data) {
    if (!data) return;
    // V15: a new roster (substitution, card) is the server's present; the picture shows it when it gets there
    if (data.roster?.length) {
      const sig = JSON.stringify(data.roster);
      if (!st.roster.length || st.playhead === null) { st.roster = data.roster; st.rosterSig = sig; applyLooks(); }
      else if (sig !== st.rosterSig && sig !== st.rosterQ?.at(-1)?.[2]) (st.rosterQ ||= []).push([st.frames.length ? st.frames[st.frames.length - 1][0] : 0, data.roster, sig]);
    }
    if (data.hz) st.hz = data.hz;
    if (data.phase) st.phase = data.phase;
    for (const mo of data.moments || []) if (!st.moments.some(x => x.tick === mo.tick && x.text === mo.text)) st.moments.push(mo);
    if (st.moments.length > 60) st.moments.splice(0, st.moments.length - 60);
    const lastTick = st.frames.length ? st.frames[st.frames.length - 1][0] : -1;
    for (const f of data.frames || []) if (f[0] > lastTick) {
      const prev = st.frames[st.frames.length - 1];
      if (prev && f[1] < prev[1] - 30) st.secondFrom = f[0]; // the clock went back to 45:00: second half
      if (window.__rfSlide && prev && f[0] !== prev[0] + 1) (window.__rfSlide.gaps ||= []).push([prev[0], f[0]]);
      st.frames.push(f);
    }
    const keep = opts.keep || 1500;
    if (st.frames.length > keep) {   // V23: never what the picture has not shown yet (a replay or a slow PC can be far behind)
      const need = Math.min(st.playhead ?? Infinity, st.rp ? Math.min(st.rp.from, st.rp.resume) : Infinity) - 20;
      let k = st.frames.length - keep; if (st.frames.length < keep * 3) while (k > 0 && st.frames[k - 1][0] > need) k--;
      if (k > 0) st.frames.splice(0, k);
    }
    // V16: the engine's ball actions, in time order (a server without them sends no "acts": the old guesses stay)
    if (Array.isArray(data.acts)) {
      st.hasActs = true;
      for (const a of data.acts) {
        const t = actTime(a), last = st.acts[st.acts.length - 1];
        if (last && (t < actTime(last) || (t === actTime(last) && st.acts.some(x => x[A_TICK] === a[A_TICK] && x[A_KIND] === a[A_KIND] && x[A_P] === a[A_P] && x[A_F] === a[A_F])))) continue;
        st.acts.push(a);
      }
      const t0 = st.frames.length ? st.frames[0][0] : 0;
      let k = 0; while (k < st.acts.length && st.acts[k][A_TICK] < t0) k++;
      if (k) { for (const a of st.acts.slice(0, k)) st.actDone.delete(actKey(a)); st.acts.splice(0, k); }
    }
  }
  const actKey = a => a[A_TICK] + ':' + a[A_F] + ':' + a[A_KIND] + ':' + a[A_P];
  /** Actions whose moment lies in [from, to] (frame ticks, fractional). */
  function actsBetween(from, to) {
    const out = [];
    for (const a of st.acts) { const t = actTime(a); if (t > to) break; if (t >= from) out.push(a); }
    return out;
  }
  /** The last action at or before tick t (frame ticks, fractional). */
  function actAt(t) {
    let best = null;
    for (const a of st.acts) { if (actTime(a) > t) break; best = a; }
    return best;
  }
  const latestTick = () => st.frames.length ? st.frames[st.frames.length - 1][0] : 0;
  // which half a frame belongs to (the clock passes 45:00 in first-half added time, so it is not enough)
  function secondHalf(tick, clock) {
    if (st.secondFrom != null) return tick >= st.secondFrom;
    if (clock < 2700) return false;
    if (clock > 2700 + 185) return true;
    return st.phase === 'second' || st.phase === 'finished';
  }
  const clockText = (c, second) => { const end = second ? 90 : 45, min = Math.floor(c / 60) + 1; return min > end ? `${end}+${min - end}'` : `${min}'`; };
  function sample(tick) {
    const fs = st.frames; if (!fs.length) return null;
    if (tick <= fs[0][0]) return { a: fs[0], b: fs[0], t: 0 };
    let lo = 0, hi = fs.length - 1;
    if (tick >= fs[hi][0]) return { a: fs[hi], b: fs[hi], t: 0 };
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fs[mid][0] <= tick) lo = mid; else hi = mid; }
    const a = fs[lo], b = fs[hi];
    return { a, b, t: clamp((tick - a[0]) / Math.max(1, b[0] - a[0]), 0, 1) };
  }

  // ---------------------------------------------------------------- demo (menu background): warm-up drills
  function setupDemo() {
    st.players.forEach((p, i) => {
      const side = p.side ? 1 : -1;
      p.pos.set(side * (8 + (i % 11) * 3.2), 0, -20 + ((i * 7) % 40));
      p.demo = { target: p.pos.clone(), wait: Math.random() * 3 };
      p.holder.position.copy(p.pos);
    });
    st.demoBall = { pos: new THREE.Vector3(0, 0.11, 0), vel: new THREE.Vector3(), owner: null, t: 0 };
  }
  function stepDemo(dt, now) {
    const db = st.demoBall;
    // a rondo in each half + keepers in goal
    db.t -= dt;
    if (db.t <= 0) {
      const outfield = st.players.filter(p => !p.gk);
      const from = db.owner || outfield[0];
      const to = outfield.filter(p => p.side === from.side && p !== from).sort(() => Math.random() - 0.5)[0];
      if (to) { oneShot(from, 'Kick_Soccerball', 0.5); const d = to.pos.clone().sub(db.pos); d.y = 0; const dist = d.length(); db.vel.copy(d.normalize().multiplyScalar(clamp(dist * 1.2, 6, 18))); db.owner = to; db.t = clamp(dist / 9, 1.2, 3.2); }
    }
    db.pos.addScaledVector(db.vel, dt); db.vel.multiplyScalar(Math.pow(0.45, dt)); db.pos.y = 0.11;
    ball.position.copy(db.pos); ball.rotation.z -= db.vel.x * dt * 4; ball.rotation.x += db.vel.z * dt * 4;
    blob.position.set(db.pos.x, 0.012, db.pos.z);
    for (const p of st.players) {
      const d = p.demo;
      if (p.gk) { d.target.set((p.side ? 1 : -1) * (W / 2 - 1.5), 0, Math.sin(now / 1700 + p.i) * 2); }
      else if (db.owner === p) d.target.copy(db.pos).setY(0);
      else { d.wait -= dt; if (d.wait <= 0) { const side = p.side ? 1 : -1; d.target.set(side * (6 + Math.random() * 30), 0, -26 + Math.random() * 52); d.wait = 3 + Math.random() * 5; } }
      moveToward(p, d.target, dt, db.owner === p ? 5 : 2.2);
      p.mixer.update(dt);
    }
  }
  function moveToward(p, target, dt, max) {
    const d = target.clone().sub(p.pos); d.y = 0; const L = d.length();
    const want = L < 0.3 ? 0 : Math.min(L * 1.2, max);
    p.vel.lerp(d.normalize().multiplyScalar(want), Math.min(1, dt * 3));
    p.pos.addScaledVector(p.vel, dt); p.holder.position.copy(p.pos);
    locomotion(p, p.vel.length(), dt, null);
  }
  // standing animations: if the engine moves the player during one of these, stop it and let him walk/run
  // V18: the player's position (G/D/M/A) from the roster, and the shared helpers the position modules may use
  function roleOf(p) { return p.gk ? 'G' : (st.roster?.[p.i]?.pos || 'M'); }
  function roleHooks(p) { return ROLE_ANIM[roleOf(p)] || {}; }
  const ANIM_CTX = {
    THREE, st, play: (p, n, f) => play(p, n, f), oneShot: (p, n, d) => oneShot(p, n, d), trotBlend: (p, t, dt) => trotBlend(p, t, dt),
    strideOf: (p, n) => strideOf(p, n), clamp, toX, toZ, sample: t => sample(t), roleOf: p => roleOf(p),
    CONTACT, A: { TICK: A_TICK, F: A_F, KIND: A_KIND, P: A_P, X0: A_X0, Y0: A_Y0, X1: A_X1, Y1: A_Y1, APEX: A_APEX, OUT: A_OUT, RS: A_RS },
    inHands: a => inHands(a), ballPos: () => ball.position, onScreen: v => ballDraw.onScreen(v), players: () => st.players, actsBetween: (a, b) => actsBetween(a, b)
  };
  const IDLE = new Set(['Breathing_Idle', 'Goalkeeper_Idle']);
  const FALLS = new Set(['Fall_Flat', 'Tripping', 'SweepFall', 'KnockedDown', 'Trip', 'Injured_Down']);
  // V22: how far each turn clip has turned the body at every tenth of its length (degrees, + = to his left)
  const TURN_YAW = { Turn_L90: [-6, 1, 11, 18, 25, 31, 39, 52, 68, 78, 84], Turn_R90: [7, 2, -4, -11, -20, -31, -49, -71, -81, -89, -96],
    Run_Turn_180: [3, -4, -17, -35, -46, -60, -82, -108, -134, -159, -177], Sprint_Turn: [1, -4, -1, -2, -15, -27, -36, -36, -37, -51, -59] };
  // V23: an outfield player for one picture: his position module first (kicks, touches, tackles, reactions), then the legs
  function locomoteOutfield(p, speed, dt, faceTo) {
    const rate = Math.max(0.3, (st.hz / 10) * (st.slow || 1)), role = roleOf(p), L = p.legs, m = p.mot?.fresh ? p.mot : freeMotion(p, p.vel.x / rate, p.vel.z / rate, dt * rate);
    const real = Math.hypot(m.vx, m.vz), yaw0 = p.yaw;
    m.fresh = false; p.yawWant = null; p.lock = null;
    if (LEG_CLIPS.has(p.cur)) p.busy = 0;
    if (p.busy > 0 && STANDING.has(p.cur) && !p.cur.startsWith('Throw_In') && !p.sp && real > 0.9) p.busy = 0;
    if (p.busy > 0.02 && FALLS.has(p.cur) && Math.hypot(m.ox || 0, m.oz || 0) > 1.2) p.busy = 0.02;   // V22: a man on the grass whom the engine already runs off gets up now (V23: he stays on his spot, see motion())
    { const a = p.A[p.cur]; if (p.busy > 0 && a.paused && a.time > 0.1 && real > 0.6 && !FALLS.has(p.cur)) p.busy = 0; }   // his clip is over and he is moving: back on his legs, not frozen in its last pose
    const h = roleHooks(p).locomotion, done = !!h && !p.scene && h(p, { speed: real * rate, real, rate, dt, faceTo, prevReal: p.lastReal ?? real }, ANIM_CTX) === true;
    p.lock = null;                                               // the turn clips are not used here (see legs.js)
    const stance = done && (p.cur === 'D_Stance' || p.cur === 'Soccer_Idle' || (p.busy <= 0 && !LEG_CLIPS.has(p.cur)));   // a stance his module asks for (one of its own: the shared ready stance)
    if (LEG_CLIPS.has(p.cur)) p.busy = 0;
    else if (!done || p.busy <= 0) {
      if (real > 0.25) turnStep(p, Math.atan2(p.vel.x, p.vel.z), 9, dt);
      else if (faceTo && p.busy <= 0) turnStep(p, Math.atan2(faceTo.x - p.pos.x, faceTo.z - p.pos.z), 4, dt);
      if (!done) p.busy -= dt;
      if (p.busy <= 0 && !finishSlide(p, real)) {
        // after a fall he gets up properly instead of popping back onto his feet
        // (V23: not after a slide: that clip ends on his feet, he went down on his hands and got up a second time)
        if (p.A.Stand_Up && FALLS.has(p.cur)) { play(p, 'Stand_Up', 0.2); p.A.Stand_Up.timeScale = clamp(rate * 0.75, 1, 2.2) * (Math.hypot(m.ox || 0, m.oz || 0) > 0.6 ? 1.6 : 1); p.busy = p.A.Stand_Up.getClip().duration / p.A.Stand_Up.timeScale * 0.85; }
        else play(p, 'Breathing_Idle', 0.3);
      }
    }
    p.lastReal = real;
    if (p.sp) { m.vx = m.lx = p.sp.vx || 0; m.vz = m.lz = p.sp.vz || 0; m.ax = m.az = 0; m.held = false; }   // his set-piece routine moves him, not the engine
    const free = LEG_CLIPS.has(p.cur) || OVER_LEGS.has(p.cur);
    if (p.aim != null && (st.playhead > p.aimT + 0.1 * st.hz || st.playhead < p.aimT - 1.5 * st.hz)) p.aim = null;
    L.own += ((p.owner ? 1 : 0) - L.own) * Math.min(1, dt * 5);
    if (free && !p.sp) {
      // how ready he stands: all the way when his module asks for it (a carrier to stop, a kick-off), a little when the ball is near
      const bd = Math.hypot(ball.position.x - p.pos.x, ball.position.z - p.pos.z);
      L.ready = stance ? 1 : p.owner ? 0.3 : clamp((30 - bd) / 30, 0, 0.6);
      p.yaw = yaw0; steer(p, dt, role, p.owner ? null : faceTo, done ? p.yawWant : null, st.playhead);
    }
    if (!free && L.turn) L.turn.off = true;                      // a ball move, a fall: it turns him now
    stepLegs(p, dt);
    p.holder.rotation.y = p.yaw;
  }
  const STANDING = new Set(['Receive_Ball', 'Trap_C', 'GK_Catch4', 'GK_Catch1', 'GK_Scoop2', 'GK_BodyBlock', 'GK_Overhand', 'GK_DropKick2', 'Cheer', 'FistPump', 'Excited', 'Clapping', 'Defeated', 'Angry', 'Surprised', 'Header_Stand', 'Soccer_Pass', 'GK_Scoop', 'Victory', 'Celebrate_Victory', 'Celebrate_Fist_Pump', 'Disappointed', 'Arguing', 'Throw_In', 'GK_Throw', 'GK_Drop_Kick', 'Penalty_Kick', 'Goalkeeper_Catch', 'GK_Catch_Stand', 'Ref_Point', 'Ref_Card']);
  function locomotion(p, speed, dt, faceTo) {
    if (p.legs) return locomoteOutfield(p, speed, dt, faceTo);   // V23: everything below is the keeper's
    // V14.4: pick the animation from the player's real speed (screen speed ÷ game speed) and make the legs
    // keep up with the body at any game speed, so nobody skates across the grass
    const rate = Math.max(0.3, (st.hz / 10) * (st.slow || 1)), real = speed / rate;
    const angTo = (x, z) => Math.atan2(x, z), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    const turnTo = (ry, k) => turnStep(p, ry, k, dt, p.gk ? 9 : 8);   // V21: outfield players never snap round in one frame (V22: nor the keeper)
    // V15: a turn animation (90° on the spot, 180° while running) turns the body itself, so the holder keeps its
    // heading until the end and then takes the new one in a single step, exactly where the animation ends
    if (p.lock) {
      if (real > 0.9 && p.lock.still) p.lock.t = 0;               // he set off: the turn on the spot gives way
      p.lock.t -= dt; p.holder.rotation.y = p.lock.yaw;
      if (p.lock.t > 0) return;
      // V22: ...by as much as the clip has really turned him by now (measured on the hips, TURN_YAW): a turn cut short
      // (he set off) or a clip that turns less than the nominal angle (Sprint_Turn: 60°) left him up to 120° off
      { const c = p.A[p.cur], tb = TURN_YAW[p.cur];
        if (c && tb) { const u = clamp(c.time / c.getClip().duration, 0, 1) * 10, k = Math.min(9, Math.floor(u)); p.yaw = p.lock.yaw + (tb[k] + (tb[k + 1] - tb[k]) * (u - k)) * Math.PI / 180; }
        else p.yaw = p.lock.yaw + p.lock.add; }
      p.holder.rotation.y = p.yaw; p.lastYaw = p.yaw;
      // V22: a cut, not a blend: the holder has just taken the turn, so the turn clip (which carries the same turn in
      // its own bones) would show him facing backwards for as long as it faded out — a 90° twitch at the end of every turn
      const next = p.lock.next; p.lock = null; play(p, next, 0);
      return;
    }
    if (p.busy > 0 && STANDING.has(p.cur) && !p.cur.startsWith('Throw_In') && !p.sp && real > 0.9) p.busy = 0;
    // V22: a man on the grass whom the engine already runs off gets up now (quickly) — he used to pop onto his feet
    if (p.busy > 0.02 && FALLS.has(p.cur) && real > 3) p.busy = 0.02;
    // V18: the player's position module may take over the locomotion for this frame
    { const h = !p.scene && roleHooks(p).locomotion; if (h && h(p, { speed, real, rate, dt, faceTo, prevReal: p.lastReal ?? real }, ANIM_CTX) === true) return; }
    // the keeper shuffles sideways along his line, facing the ball
    if (p.gk && faceTo && !p.owner && p.busy <= 0 && real > 0.3 && real < 3.6 && (p.A.GK_Side_A || p.A.GK_Step_Left)) {
      turnTo(angTo(faceTo.x - p.pos.x, faceTo.z - p.pos.z), 6);
      const lat = (p.vel.x * -Math.cos(p.yaw) + p.vel.z * Math.sin(p.yaw)) / speed; // + = to his right
      if (Math.abs(lat) > 0.6) {
        p.holder.rotation.y = p.yaw;
        const name = p.A.GK_Side_A ? (lat > 0 ? 'GK_Side_B' : 'GK_Side_A') : (lat > 0 ? 'GK_Step_Right' : 'GK_Step_Left');
        play(p, name, 0.2); p.A[name].timeScale = clamp(speed / strideOf(p, name), 0.3, 8); trotBlend(p, 0, dt);
        return;
      }
    }
    // defenders and midfielders keep their eyes on the ball: eight directions (forward, diagonals, sideways, backwards)
    const gv = real, gdir = angTo(p.vel.x, p.vel.z);
    let mode = 'fwd';
    if (faceTo && !p.owner && gv > 0.6 && gv < 5.2 && real > 0.3 && p.A.Jog_Backward && p.busy <= 0) {
      const fx = faceTo.x - p.pos.x, fz = faceTo.z - p.pos.z;
      const a = wrap(gdir - angTo(fx, fz));        // where he goes, seen from where he looks (+ = his left)
      const A = Math.abs(a), side = a > 0 ? 'L' : 'R';
      let want = A < 0.6 ? 'fwd' : A < 1.2 ? (p.A.Jog_Diag_FL ? 'F' + side : 'fwd') : A < 2.0 ? 'S' + side : A < 2.6 ? (p.A.Jog_Diag_BL ? 'B' + side : 'back') : 'back';
      // V21: nobody backpedals or side-steps at running pace — above a jog he turns and runs, looking back over his
      // shoulder (midfielders ran backwards at 4-5 m/s for a tenth of the match); some slack so it does not flicker
      if (!p.gk && want !== 'fwd') { const slack = p.mode && p.mode !== 'fwd' ? 0.3 : 0; if (gv > (A < 1.2 ? 4.2 : A < 2.0 ? 3.3 : 3.0) + slack) want = 'fwd'; }
      if (want !== p.mode) { p.modeT = (p.modeT || 0) + dt; if (p.modeT > (p.gk ? 0.18 : want === 'fwd' && gv > 3.2 ? 0.06 : 0.3)) { p.mode = want; p.modeT = 0; } } else p.modeT = 0;   // (V22: out of a backpedal at once when he has to run)
      mode = p.mode || 'fwd';
      if (mode !== 'fwd') {
        // the clip already runs at its own angle; the body faces so that angle lines up with the way he really goes
        const off = { FL: 0.785, FR: -0.785, SL: 1.571, SR: -1.571, BL: 2.356, BR: -2.356, back: Math.PI }[mode];
        turnTo(gdir - off, 7);
      }
    } else p.mode = 'fwd';
    if (mode !== 'fwd') {
      p.holder.rotation.y = p.yaw;
      const slow = gv < (p.cur.startsWith('Strafe_Walk') ? 2.5 : 1.9);   // (V22: with slack: the two side-steps flickered at 2.2 m/s)
      const name = { back: 'Jog_Backward', SL: slow && p.A.Strafe_Walk_L ? 'Strafe_Walk_L' : 'Strafe_Left', SR: slow && p.A.Strafe_Walk_R ? 'Strafe_Walk_R' : 'Strafe_Right',
        FL: 'Jog_Diag_FL', FR: 'Jog_Diag_FR', BL: 'Jog_Diag_BL', BR: 'Jog_Diag_BR' }[mode];
      play(p, name, 0.22); p.A[name].timeScale = clamp(speed / strideOf(p, name), 0.3, 8); trotBlend(p, 0, dt);
      p.lastReal = real; return;
    }
    p.lastReal = real;
    const ts = clamp(rate * 0.75, 1, 2.2);
    if (real > 0.25) turnTo(angTo(p.vel.x, p.vel.z), 9);
    else if (faceTo && p.busy <= 0) {
      // standing still and the ball is to the side: a real 90° turn on the spot (the feet step round)
      const d = wrap(angTo(faceTo.x - p.pos.x, faceTo.z - p.pos.z) - p.yaw);
      if (Math.abs(d) > 1.2 && p.A.Turn_L90 && !p.owner && IDLE.has(p.cur)) {
        const name = d > 0 ? 'Turn_L90' : 'Turn_R90';
        play(p, name, 0.15); p.A[name].timeScale = ts;
        p.lock = { yaw: p.yaw, add: d > 0 ? Math.PI / 2 : -Math.PI / 2, t: p.A[name].getClip().duration / ts * 0.9, next: p.gk ? 'Goalkeeper_Idle' : 'Breathing_Idle', still: true };
        p.holder.rotation.y = p.yaw; return;
      }
      turnTo(angTo(faceTo.x - p.pos.x, faceTo.z - p.pos.z), 4);
    }
    p.holder.rotation.y = p.yaw;
    if (p.busy > 0) {
      trotBlend(p, 0, dt * 3); p.busy -= dt;
      if (p.busy <= 0 && !finishSlide(p, real)) {
        // after a fall he gets up properly instead of popping back onto his feet
        if (p.A.Stand_Up && (FALLS.has(p.cur) || (p.cur === 'Slide_Tackle' && real < 1))) { play(p, 'Stand_Up', 0.2); p.A.Stand_Up.timeScale = clamp(rate * 0.75, 1, 2.2) * (real > 1 ? 1.6 : 1); p.busy = p.A.Stand_Up.getClip().duration / p.A.Stand_Up.timeScale * 0.85; }
        else play(p, p.gk ? 'Goalkeeper_Idle' : 'Breathing_Idle', 0.3);
      }
      return;
    }
    // walk · jog · run · sprint, with some slack so a player near a threshold does not flicker between two
    const hasWalk = !!p.A.Walk2, hasRun = !!p.A.Run && !p.owner;
    const up = n => p.cur === n ? -0.3 : 0.2;
    let name;
    if (real <= (p.cur === 'Breathing_Idle' || p.cur === 'Goalkeeper_Idle' ? 0.3 : 0.18)) name = p.gk ? 'Goalkeeper_Idle' : 'Breathing_Idle';
    else if (real > 4.6 + up('Sprint')) name = 'Sprint';
    else if (p.owner) name = 'Dribble';
    else if (hasRun && real > 3.0 + up('Run') + (p.cur === 'Sprint' ? -0.3 : 0)) name = 'Run';
    else if (hasWalk && real < 1.9 - up('Walk2') + (p.cur === 'Jog_Forward' ? -0.3 : 0)) name = 'Walk2';
    else name = 'Jog_Forward';
    let trot = 0;
    if (name === 'Breathing_Idle' || name === 'Goalkeeper_Idle') play(p, name, 0.35);
    else {
      play(p, name);
      // below the walk's own pace (or the jog's, without a walk) the strides get shorter, never slow-motion legs
      const base = strideOf(p, name), w = name === 'Walk2' ? clamp(real / 1.2, 0.55, 1) : !hasWalk && name === 'Jog_Forward' ? clamp((real - 0.1) / 2.0, 0.35, 1) : 1;
      trot = (1 - w) / w;
      p.A[name].timeScale = clamp(speed / (base * w), 0.3, 8);
    }
    trotBlend(p, trot, dt);
  }

  // V15: the body leans into a curve (more when faster) and a little forward when speeding up, back when braking,
  // the way a runner does; nothing while a kick, tackle or fall is playing
  function bodyLean(p, dt, rate) {
    if (p.legs) return leanLegs(p, dt, LEG_CLIPS.has(p.cur) || OVER_LEGS.has(p.cur) && !p.cur.startsWith('Throw'));
    const k = Math.max(dt, 1e-3), sp = p.vel.length() / Math.max(rate, 0.3);
    const om = Math.atan2(Math.sin(p.yaw - (p.lastYaw ?? p.yaw)), Math.cos(p.yaw - (p.lastYaw ?? p.yaw))) / k * Math.max(rate, 0.3) ** -1;
    const acc = (sp - (p.lastSp ?? sp)) / k;
    p.lastYaw = p.yaw; p.lastSp = sp;
    const free = p.busy <= 0;
    const roll = free ? clamp(-om * sp * 0.032, -0.24, 0.24) : 0, pitch = free ? clamp(acc * 0.015, -0.07, 0.1) : 0;
    p.lean = lerp(p.lean || 0, roll, Math.min(1, dt * 5)); p.tilt = lerp(p.tilt || 0, pitch, Math.min(1, dt * 4));
    p.model.rotation.z = p.lean; p.model.rotation.x = p.tilt;
  }
  function trotBlend(p, target, dt) {
    if (p.legs) return;                                          // V23: the mix shortens the steps itself
    const t = p.A.Trot_Base; if (!t) return;
    const w = t.getEffectiveWeight(); t.setEffectiveWeight(w + (target - w) * Math.min(1, dt * 20));
  }
  // test helper (window.__rfSlide = {}): counts frames where the legs do not match how fast the player moves
  const OWN_FEET = new Set(['Pass_Run', 'KneeSlide', 'Strike_Run', 'Run_Turn_180', 'Turn_L90', 'Turn_R90', 'Slide_Tackle', 'Run_Stop', 'Idle_Sprint', 'Soccer_Tackle', 'Header_Jump']);
  function slideCheck(p, speed) {
    const S = window.__rfSlide; S.n = (S.n || 0) + 1; (S.use ||= {})[p.cur] = (S.use[p.cur] || 0) + 1;
    const tb = p.A.Trot_Base ? p.A.Trot_Base.getEffectiveWeight() : 0;
    const ref = STRIDE[p.cur] ? strideOf(p, p.cur) / (1 + tb) : 0;
    let bad = false;
    if (ref) { const legs = ref * (p.A[p.cur].timeScale || 1); bad = speed > 0.3 && Math.abs(legs - speed) / Math.max(speed, legs) > 0.35; }
    else bad = speed > 0.6 && !OWN_FEET.has(p.cur); // standing animation (idle, celebration…) while the body moves
    if (bad && ref && (S.ex ||= []).length < 12) S.ex.push([p.cur, +speed.toFixed(2), +(p.A[p.cur].timeScale || 0).toFixed(2), +(st.hz / 10 * (st.slow || 1)).toFixed(2), p.busy > 0, p.A[p.cur].getEffectiveWeight().toFixed(2), +tb.toFixed(2), !!p.A.Trot_Base, p.A.Trot_Base?.isRunning?.()]);
    if (bad) { S.bad = (S.bad || 0) + 1; const k = (ref ? 'pernas:' : 'parado:') + p.cur; (S.by ||= {})[k] = (S.by[k] || 0) + 1; }
  }

  // ---------------------------------------------------------------- officials
  function stepOfficials(dt) {
    if (!st.officials.length) return;
    const bp = ball.position;
    // V21: match ticks per real second as played right now (game speed, slow motion, catching up): signals are timed in match time
    if (st.refPh != null && dt > 0) st.tps = lerp(st.tps || st.hz, clamp((st.playhead - st.refPh) / dt, 2, 80), Math.min(1, dt * 4));
    st.refPh = st.playhead;
    const xs = st.players.filter(p => p.holder.visible).map(p => p.pos.x);
    const pos = xs.filter(x => x > 0).sort((a, b) => b - a), neg = xs.filter(x => x < 0).sort((a, b) => a - b);
    for (const o of st.officials) {
      let tx, tz;
      const fc = o.role === 'ref' && st.foul && st.playhead >= st.foul.tick && st.playhead - st.foul.tick < 70 ? st.foul : null;
      if (fc) {
        // V21: a foul: he runs to the spot (stopping ~4 m short of it), blows and points; the card comes out after that
        const ax = o.pos.x - fc.x, az = o.pos.z - fc.z, ad = Math.hypot(ax, az) || 1, since = st.playhead - fc.tick;
        tx = fc.x + ax / ad * 4; tz = fc.z + az / ad * 4;
        if (!fc.point && (ad < 5.5 || since > 25)) { fc.point = true; refAct('Ref_Point', fc.card ? 10 : 16, fc.spot); }
        else if (fc.point && fc.card && !fc.shown && since >= CARD_LAG && o.busy <= 0) {
          fc.shown = true; refAct('Ref_Card', 22, fc.card.pos, fc.colour);
          // the booked player protests, or just takes it
          if (fc.card.booked?.argue) oneShot(fc.card, 'Arguing', 2.2);
          fc.card.booked = null;
        }
        if (o.busy > 0) { tx = o.pos.x; tz = o.pos.z; o.vel.set(0, 0, 0); }   // he stands still while he signals
      } else if (o.role === 'ref') {
        // diagonal system: a few metres away from the play, on the side away from the near assistant
        tx = clamp(bp.x * 0.85 - Math.sign(bp.x || 1) * 5, -W / 2 + 12, W / 2 - 12);
        tz = clamp(bp.z * 0.6 + (bp.z > 0 ? -9 : 9) * 0.8, -H / 2 + 5, H / 2 - 5);
        // V21: never more than ~13 m from the ball (he was up to 25 m away and arrived late at fouls)
        const fx = tx - bp.x, fz = tz - bp.z, fd = Math.hypot(fx, fz);
        if (fd > 13) { tx = bp.x + fx / fd * 13; tz = bp.z + fz / fd * 13; }
        if (o.busy > 0 && st.offCall && st.playhead >= st.offCall.tick && st.playhead - st.offCall.tick < 30) { tx = o.pos.x; tz = o.pos.z; o.vel.set(0, 0, 0); }   // V22: he stands while he signals the offside
      } else if (o.role === 'ar1') { // near touchline, right half: level with the second-last defender (or the ball)
        tx = clamp(Math.max(bp.x, pos[1] ?? 0, 0), 0, W / 2); tz = -H / 2 - 1.2;
      } else { // far touchline, left half
        tx = clamp(Math.min(bp.x, neg[1] ?? 0, 0), -W / 2, 0); tz = H / 2 + 1.2;
      }
      if (o.flagUp > 0) { tx = o.pos.x; o.vel.set(0, 0, 0); }   // V22: the assistant stops where he saw it, flag up
      const dx = tx - o.pos.x, dz = tz - o.pos.z, d = Math.hypot(dx, dz);
      // the match plays faster than real time: the officials keep up with it like the players do
      const rate = clamp((st.hz / 10) * (st.slow || 1), 0.5, 6);
      const vmax = (fc ? 8.5 : o.role === 'ref' ? 7 : 7.5) * rate, sp = Math.min(vmax, d * 1.6 * rate);
      o.vel.lerp(tmp.set(d > 0.05 ? dx / d * sp : 0, 0, d > 0.05 ? dz / d * sp : 0), Math.min(1, dt * 4 * rate));
      o.pos.addScaledVector(o.vel, dt);
      // assistants run sideways along the line, everybody keeps an eye on the ball
      const eye = o.busy > 0 && o.look ? o.look : bp;                 // V21: while he signals he looks at the player concerned
      const ry = o.flagUp > 0 ? (o.pos.z < 0 ? 0 : Math.PI) : Math.atan2(eye.x - o.pos.x, eye.z - o.pos.z);   // V22: flag up, he faces the pitch
      // V24: officials run, side-step and turn on the same legs as the players (they skated on nine steps out of ten)
      if (o.busy > 0) {
        const dr = Math.atan2(Math.sin(ry - o.yaw), Math.cos(ry - o.yaw)); o.yaw += dr * Math.min(1, dt * 5);
        o.busy -= dt; if (o.busy <= 0) { if (o.card) o.card.visible = false; play(o, 'Breathing_Idle', 0.25); }
      }
      const m = freeMotion(o, o.vel.x / rate, o.vel.z / rate, dt * rate); m.x = o.pos.x; m.z = o.pos.z;
      o.aim = o.flagUp > 0 ? ry : null; o.aimIn = 0.5;
      if (o.busy <= 0) steer(o, dt, 'D', eye, null, st.playhead);
      stepLegs(o, dt); o.holder.rotation.y = o.yaw;
      const f = o.holder.userData.flag;
      freeFeet(o); o.mixer.update(dt); plantFeet(THREE, o, dt);
      if (f) { o.flagUp = Math.max(0, o.flagUp - dt); flagArm(o, f); }
    }
  }
  function keeperReact(mo) {
    const s2 = sample(mo.tick); if (!s2) return;
    const f = s2.b, x = toX(f[2] / 10), z = toZ(f[3] / 10), y = f[4] / 10;
    const g0 = st.players[0], g1 = st.players[11];
    const k = g0 && g1 ? (Math.hypot(g0.pos.x - x, g0.pos.z - z) < Math.hypot(g1.pos.x - x, g1.pos.z - z) ? g0 : g1) : g0 || g1;
    if (!k || Math.hypot(k.pos.x - x, k.pos.z - z) > 9) return;
    const lat = (x - k.pos.x) * -Math.cos(k.yaw) + (z - k.pos.z) * Math.sin(k.yaw); // + = to the keeper's right
    let name;
    if (Math.abs(lat) < 0.9) name = y > 1.5 ? 'GK_Catch_Stand' : y < 0.35 ? 'GK_Scoop' : 'GK_Block';
    else name = lat > 0 ? 'GK_Dive_Right' : 'GK_Dive_Left';
    if (!oneShot(k, name, name.startsWith('GK_Dive') ? 1.8 : 1.3)) oneShot(k, Math.abs(lat) > 1.2 ? 'Goalkeeper_Diving_Save' : 'Goalkeeper_Catch', 1.6);
  }
  // the referee signals: points to a foul, shows a card (yellow or red, held in his right hand)
  // dur: length of the signal in match ticks (V21), so it fits the engine's pause at any game speed
  function refAct(name, dur, at, cardColor) {
    const o = st.officials.find(q => q.role === 'ref'); if (!o || !o.A[name]) return;
    const nx = o.A[name]; nx.setLoop(THREE.LoopOnce, 1); nx.clampWhenFinished = true;
    if (o.cur === name) { nx.reset(); nx.play(); } else play(o, name, 0.15);
    // V21: at a faster game speed the signal is quicker too, so it still ends before the free kick is taken
    const secs = dur / (st.tps || st.hz || 10);
    nx.timeScale = clamp(0.13 * dur / secs, 1, 3);                   // 1.3× at normal speed, the same gesture in fewer real seconds when faster
    o.busy = secs; o.look = at || null;
    if (at) o.yaw = Math.atan2(at.x - o.pos.x, at.z - o.pos.z);
    if (o.card) { o.card.visible = !!cardColor; o.card.scale.setScalar(1.6); if (cardColor) o.card.material.color.setHex(cardColor); }   // V21: a little oversized, to be read from the stands
  }
  // V22: the offside signal: the right arm goes straight up with the flag in the hand (there is no clip for it: the
  // arm is turned after the animation, eased in and out); otherwise the flag hangs at his side as before
  const FLAG_UP = 2.2, armQ = new THREE.Quaternion(), armP = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  function flagArm(o, f) {
    const k = o.flagUp > 0 ? Math.min(1, (FLAG_UP - o.flagUp) / 0.25, o.flagUp / 0.25) : 0;
    if (o.arm === undefined) { o.arm = o.holder.getObjectByName('mixamorig5RightArm') || null; o.fore = o.holder.getObjectByName('mixamorig5RightForeArm') || null; o.hand = o.holder.getObjectByName('mixamorig5RightHand') || null; }
    if (k <= 0 || !o.arm || !o.fore || !o.hand) { f.position.set(0.32, o.flagUp > 0 ? 1.75 : 0.75, 0.08); f.rotation.z = 0; return; }
    // the bone runs along its own +Y: turn it to point up (a touch outwards), whatever the clip left in the shoulder
    o.arm.parent.updateWorldMatrix(true, false);
    o.arm.parent.getWorldQuaternion(armP).invert();
    armQ.setFromUnitVectors(UP, tmp3.set(-0.12 * Math.cos(o.yaw), 1, 0.12 * Math.sin(o.yaw)).normalize());
    o.arm.quaternion.slerp(armP.multiply(armQ), k);
    o.fore.quaternion.slerp(armQ.identity(), k);
    o.arm.updateWorldMatrix(false, true);
    o.holder.worldToLocal(o.hand.getWorldPosition(tmp3));
    f.position.set(lerp(0.32, tmp3.x, k), lerp(0.75, tmp3.y - 0.08, k), lerp(0.08, tmp3.z, k)); f.rotation.z = 0;
  }
  function raiseFlag(xWorld) {
    const o = st.officials.find(q => q.role === (xWorld > 0 ? 'ar1' : 'ar2'));
    if (o) o.flagUp = FLAG_UP;
  }

  // ---------------------------------------------------------------- V22 offside replay (broadcast "VAR" graphic)
  // Drawn on the grass, so the players stand on top of it: a blue line through the second-last defender, a line
  // through the attacker (red = offside, green = onside), the strip between them shaded, a ring under each of the two.
  let offGfx = null;
  function offsideGraphic(d) {
    if (!d) { if (offGfx) offGfx.group.visible = false; return; }
    if (!offGfx) {
      const group = new THREE.Group(); group.renderOrder = 2; scene.add(group);
      const flat = (geo, color, opacity) => {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4 }));
        m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.frustumCulled = false; group.add(m); return m;
      };
      const strip = new THREE.PlaneGeometry(1, 1), ring = new THREE.RingGeometry(0.5, 0.78, 40);
      offGfx = { group, zone: flat(strip, 0xffffff, 0.3), def: flat(strip, 0x1e6bff, 0.95), att: flat(strip, 0xffffff, 0.95), ringD: flat(ring, 0x1e6bff, 0.95), ringA: flat(ring, 0xffffff, 0.95) };
    }
    const g = offGfx, col = d.m > 0 ? 0xff2a2a : 0x22c55e, lx = toX(d.line / 10), ax = toX(d.ax / 10);
    const pd = st.players[d.def], pa = st.players[d.att];
    g.def.position.set(lx, 0.03, 0); g.def.scale.set(0.16, H, 1);
    g.att.position.set(ax, 0.032, 0); g.att.scale.set(0.16, H, 1); g.att.material.color.setHex(col);
    g.zone.position.set((lx + ax) / 2, 0.028, 0); g.zone.scale.set(Math.max(0.01, Math.abs(ax - lx)), H, 1); g.zone.material.color.setHex(col);
    g.ringD.visible = !!pd; if (pd) g.ringD.position.set(pd.pos.x, 0.036, pd.pos.z);
    g.ringA.visible = !!pa; if (pa) g.ringA.position.set(pa.pos.x, 0.036, pa.pos.z);
    g.ringA.material.color.setHex(col);
    g.group.visible = true;
  }
  /**
   * The run-in to the pass (about a second), then a freeze on the frame the ball is played, seen from a high camera
   * standing on the offside line. mo = the offside moment, mo.off = the engine's data for it (see offsideData in
   * server/engine.js). Nothing is shown when the attacker was level or behind at that moment (the flag went up for
   * the run he was making). Resolves when it ends; null when it cannot be shown.
   */
  // V22: a goal after a tight call: the scorer was onside by less than a metre when the pass to him was played. Worked
  // out from the frames (pass = last kick by a team-mate before the scorer's shot, open play only). Returns the data of
  // the graphic and the frame to stop on, or null.
  function tightOnside(from, to) {
    const goal = st.moments.find(mo => mo.res === 'goal' && mo.tick >= from && mo.tick <= to), sc = goal?.pid ? st.roster.findIndex(r => r.id === goal.pid) : -1;
    if (sc < 0) return null;
    const side = st.roster[sc].s, acts = actsBetween(from, goal.tick);
    let k = acts.length - 1; while (k >= 0 && acts[k][A_P] === sc) k--;       // back over the scorer's own touches
    const a = acts[k]; if (!a || a[A_RS] || !['pass', 'long', 'through', 'cross'].includes(a[A_KIND]) || st.roster[a[A_P]]?.s !== side) return null;
    const s0 = sample(a[A_TICK] - 1), f = s0?.a; if (!f || f[0] !== a[A_TICK] - 1 || f[0] <= from) return null;
    const X = i => f[IDX0 + 2 * i], idx = [...Array(Math.min(22, (f.length - IDX0) / 2)).keys()].filter(i => st.roster[i] && X(i) > -90);
    const gk = idx.find(i => st.roster[i].s !== side && st.roster[i].pos === 'G'); if (gk == null) return null;
    const dir = X(gk) > W * 5 ? 1 : -1, opp = idx.filter(i => st.roster[i].s !== side).sort((p, q) => (X(q) - X(p)) * dir);
    if (opp.length < 2 || (X(opp[1]) - W * 5) * dir < 0 || (X(sc) - f[2]) * dir <= 0) return null;   // own half, or behind the ball: no question of offside
    const m = (X(sc) - X(opp[1])) * dir;
    if (m > 0 || m < -(window.__rfTightM || 10)) return null;
    return { tick: f[0], hold: 1.8, data: { line: X(opp[1]), ax: X(sc), ay: f[IDX0 + 2 * sc + 1], def: opp[1], att: sc, pas: a[A_P], dir, m } };
  }
  function startOffsideReplay(mo, hold = 2.4) {
    const d = mo?.off, to = (mo?.tick || 0) - 1, from = to - 11;   // the engine decides before the step: the pass is frame tick − 1
    if (!d || !(d.m >= 1) || st.rp || st.paused || st.free || st.playhead == null || !st.frames.length || from < st.frames[0][0]) return null;
    for (const a of actsBetween(from - 1, to + 1)) st.actDone.delete(actKey(a));
    st.rp = { from, to, ticksPerSec: 10, speed: 1, slowSpeed: 0.6, slowFrom: 5, resume: st.playhead, cut: true,
      cam: { x: (toX(d.line / 10) + toX(d.ax / 10)) / 2, z: clamp(toZ(d.ay / 10) * 0.6, -14, 14) }, stop: { tick: to, hold, data: d } };
    st.playhead = from; st.camSnap = false; st.lastOwner = -1;
    for (const p of st.players) p.seen = false;   // a cut, not a run back to where they were
    return new Promise(res => { st.rp.done = res; });
  }

  // ---------------------------------------------------------------- match playback
  // which move sends the ball away: [animation, duration, fallback, fallback duration]
  function kickFor(p, bx, by, bz, fast, tick = st.playhead, at = p.pos) {
    const d = at.distanceTo(tmp2.set(toX(bx), 0, toZ(by)));
    const near = mo => mo.tick >= tick - 2 && mo.tick <= tick + 16;
    if (p.gk && d < 4) return [fast > 15 ? 'GK_Drop_Kick' : 'GK_Throw', 1.0, 'Kick_Soccerball', 0.45];
    if (bz > 1.2 && d < 2.5) return [bz > 1.9 ? 'Header_Jump' : 'Header_Stand', 1.0, 'Soccer_Header', 1.1];
    if (d >= 3.5) return null;
    const shot = st.moments.some(mo => mo.res && !NOT_SHOT.has(mo.res) && near(mo));
    const pen = st.moments.some(mo => near(mo) && /pen[aá]lti/i.test(mo.text || ''));
    // on the move he kicks in stride (the jogging kick), standing still he plants and passes
    const running = p.vel.length() / Math.max(0.3, (st.hz / 10) * (st.slow || 1)) > 1.8 && p.A.Strike_Run;
    if (!pen && running) return ['Strike_Run', shot ? 0.8 : 0.6, 'Kick_Soccerball', 0.45];
    return [pen ? 'Penalty_Kick' : shot ? 'Strike' : 'Soccer_Pass', shot ? 0.8 : 0.6, 'Kick_Soccerball', 0.45];
  }
  // V15: the view plays ~2 s behind the match, so it can see a pass or shot coming. The kick starts early enough
  // for the foot to reach the ball at the very moment it leaves, instead of starting at the contact pose afterwards.
  function planKick(owner) {
    const p = st.players[owner]; const why = r => { if (window.__rfKickWhy) window.__rfKickWhy[r] = (window.__rfKickWhy[r] || 0) + 1; };
    if (!p) return;
    if (p.kickPlanned != null && st.playhead > p.kickPlanned + st.hz * 0.6) p.kickPlanned = null;   // that kick never came
    if (p.kickPlanned != null) return why('ja');
    const rate = Math.max(1, st.hz * (st.slow || 1));                 // match ticks per real second right now
    const fs = st.frames; let i = fs.length - 1;
    while (i > 0 && fs[i - 1][0] > st.playhead) i--;
    for (; i < fs.length && fs[i][0] <= st.playhead + rate * 0.7; i++) {
      const f = fs[i]; if (f[0] <= st.playhead || f[5] === owner) continue;
      if (fs[i + 1] && fs[i + 1][5] === owner) continue;                 // a one-frame flicker (a dribble touch), not a kick
      const nxt = st.players[f[5]];
      if (f[5] >= 0 && (!nxt || nxt.side !== p.side)) return why('perdeu');           // lost to an opponent: no kick
      const g = fs[Math.min(fs.length - 1, i + 3)], span = Math.max(1, g[0] - f[0]) / rate;
      const fast = Math.hypot(g[2] - f[2], g[3] - f[3]) / 10 / span / Math.max(0.3, (st.hz / 10) * (st.slow || 1));
      const at = tmp3.set(toX(f[IDX0 + 2 * owner] / 10), 0, toZ(f[IDX0 + 2 * owner + 1] / 10));   // where he will be then
      const k = kickFor(p, f[2] / 10, f[3] / 10, g[4] / 10, fast, f[0], at); if (!k) return why('longe');
      const name = p.A[k[0]] ? k[0] : k[2], contact = CONTACT[name] ?? 0.2;
      const pf = fs[Math.max(0, i - 1)], leave = (pf[0] + f[0]) / 2;
      const ts = clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2), until = (leave - st.playhead) / rate;
      if (until < 0) return why('passou');
      if (until * ts > contact) return;                                  // not yet: wind-up starts later
      if (p.busy > until * 0.5) return why('ocupado');                   // still finishing the last move (one-touch play)
      if (!oneShot(p, name, name === k[0] ? k[1] : k[3])) return why('semanim');
      p.A[name].time = Math.max(0, contact - until * ts);
      p.busy += until; p.kickPlanned = f[0];
      return;
    }
  }

  // ---------------------------------------------------------------- V16: moves from the engine's action stream
  // did the keeper have the ball in his hands (he caught it or claimed it) before this action?
  function inHands(a) {
    for (let k = st.acts.indexOf(a) - 1; k >= 0; k--) {
      const b = st.acts[k]; if (b[A_P] !== a[A_P]) { if (KICK_KINDS.has(b[A_KIND]) || b[A_KIND] === 'ctrl' || b[A_KIND] === 'int') return false; continue; }
      return (b[A_KIND] === 'save' && /^(catch|claim)/.test(b[A_OUT] || '')) || (b[A_KIND] === 'int' && b[A_OUT] === 'gk');
    }
    return false;
  }
  /** The clip for an action: [animation, duration, fallback, fallback duration] or null (no suitable clip). */
  // V18: a pass looks like a pass — the side-foot (Soccer_Pass) for every pass and through ball up to 30 m, for every
  // position. The big kicking style (Strike / Strike_Run) stays for shots, crosses, clearances and long balls / switches.
  const STRIKES = new Set(['Strike', 'Strike_Run', 'Kick_Soccerball', 'Scissor_Kick']);
  function passStyle(p, a, clip) {
    if (!clip || p.gk) return clip;
    const kind = a[A_KIND], rs = a[A_RS] || '';
    if (kind !== 'pass' && kind !== 'through') return clip;
    if (rs === 'corner' || rs === 'pen' || rs === 'throw') return clip;
    if (!STRIKES.has(clip[0]) && clip[0] !== 'Soccer_Pass') return clip;
    const len = Math.hypot(a[A_X1] - a[A_X0], a[A_Y1] - a[A_Y0]) / 10;
    // V20: on the run the standing side-foot cannot play (it was cancelled at once and the ball left a sprinting player
    // with no kick at all) — a soft kick in stride instead
    const v = speedAt(ANIM_CTX, p.i, actTime(a)) ?? p.vel.length() / Math.max(0.3, (st.hz / 10) * (st.slow || 1)), running = !p.sp && v > 1.0 && !!p.A.Pass_Run;   // (V23: how fast he will be at the kick, not half a second before; V22: p.sp = set-piece routine, he is standing)
    // V23: up to 13 m (43 ft) a push with the inside of the foot, short and low, standing or in stride; on the run a ball to
    // his right goes with the left foot (across the body he had to twist 60° for it)
    if (!p.sp && p.A.Pass_Short) {
      const left = running && p.vel.length() > 0.5 && Math.sin(Math.atan2(a[A_X1] - a[A_X0], a[A_Y1] - a[A_Y0]) - Math.atan2(p.vel.x, p.vel.z)) < -0.4 ? '_L' : '';
      if (len <= 13 && (a[A_APEX] || 0) < 8) return ['Pass_Short' + left, 0.5, 'Soccer_Pass', 0.6];
      if (running && len <= 30) return ['Pass_Run' + left, 0.62, 'Strike_Run', 0.6];
    }
    if (running && len <= 30) return ['Pass_Run', 0.62, 'Strike_Run', 0.6];
    if (!STRIKES.has(clip[0]) || len > 30) return clip;
    return ['Soccer_Pass', 0.6, 'Kick_Soccerball', 0.45];
  }
  function clipForAct(p, a) {
    const c = passStyle(p, a, clipForActRaw(p, a));
    // V22: a restart he has to take on the run (no time for the set-piece routine, see setPiece) is kicked in stride,
    // not with a planted clip skating over the grass
    if (c && !p.gk && !p.sp && a[A_RS] && a[A_RS] !== 'throw' && (c[0] === 'Strike' || c[0] === 'Soccer_Pass' || c[0] === 'Penalty_Kick' || c[0] === 'Penalty_B') && p.A.Strike_Run && (speedAt(ANIM_CTX, p.i, actTime(a)) ?? 0) > 2.5) return ['Strike_Run', 0.8, c[0], c[1]];
    return c;
  }
  function clipForActRaw(p, a) {
    { const h = roleHooks(p).clipForAct; if (h) { const r = h(p, a, ANIM_CTX); if (r !== undefined) return r; } }   // V18: position module first
    const kind = a[A_KIND], o = String(a[A_OUT] || ''), rs = a[A_RS] || '', apex = (a[A_APEX] || 0) / 10;
    const running = !p.sp && p.vel.length() / Math.max(0.3, (st.hz / 10) * (st.slow || 1)) > 1.8 && !!p.A.Strike_Run;
    if (kind === 'throw' || rs === 'throw') return ['Throw_In', 1.6, 'Soccer_Pass', 0.6];
    if (kind === 'pen') return ['Penalty_B', 0.8, 'Penalty_Kick', 0.8];
    if (kind === 'header') return o === 'knock' || o === 'corner' ? ['Header_Stand', 1.0, 'Soccer_Header', 1.1] : o === 'clear' ? ['Header_Jump', 1.0, 'Soccer_Header', 1.1] : ['Header_A', 1.0, 'Header_Jump', 1.0];
    // V16 first touches: a standing player controls the ball (chest when it arrives high); on the run the dribble carries on
    if (kind === 'ctrl' || kind === 'int') {
      const slow = p.vel.length() / Math.max(0.3, (st.hz / 10) * (st.slow || 1)) < 2.2;
      if (p.gk || !slow || o === 'gk') return null;
      if (apex > 1.1) return apex > 1.7 ? ['Header_Stand', 1.0, 'Trap_C', 1.2] : ['Trap_C', 2.3, 'Receive_Ball', 1.2];
      return a[A_TICK] % 3 === 0 ? ['Receive_Ball', 1.3, 'Soccer_Pass', 0.6] : null;   // not every touch: it would look busy
    }
    if (kind === 'dribble') return a[A_TICK] % 2 === 0 ? ['Spin', 1.0, null, 0] : null;
    if (kind === 'save') {
      const [how, dir, ht] = o.split('.');
      if (how === 'claim') return [p.vel.length() > 2 ? 'GK_Catch_Run' : 'GK_Catch3', 1.3, 'GK_Catch_Stand', 1.3];
      if (dir === 'left' || dir === 'right') return [dir === 'left' ? 'GK_Dive_Left' : 'GK_Dive_Right', 1.8, 'Goalkeeper_Diving_Save', 1.6];
      if (ht === 'high') return ['GK_Catch4', 1.3, 'GK_Catch_Stand', 1.3];
      if (ht === 'low') return [how === 'catch' ? 'GK_Scoop2' : 'GK_Scoop', 1.3, 'GK_Scoop', 1.3];
      return how === 'catch' ? ['GK_Catch1', 1.3, 'Goalkeeper_Catch', 1.3] : ['GK_BodyBlock', 1.3, 'GK_Block', 1.3];
    }
    if (kind === 'tackle') return o === 'lost' ? ['Soccer_Tackle', 1.0, 'Slide_Tackle', 1.2] : (o === 'foul' || (a[A_TICK] % 3 === 0)) && p.A.Slide_Tackle ? ['Slide_Tackle', 1.2, 'Soccer_Tackle', 1.0] : ['Soccer_Tackle', 1.0, 'Slide_Tackle', 1.2];
    if (!KICK_KINDS.has(kind)) return null;                              // ctrl, int, block, dribble: no clip of their own
    // the keeper with the ball in his hands throws it or kicks it from his hands
    if (p.gk && rs !== 'gk' && rs !== 'fk' && inHands(a)) return kind === 'pass' && Math.hypot(a[A_X1] - a[A_X0], a[A_Y1] - a[A_Y0]) < 300 ? ['GK_Overhand', 1.2, 'GK_Throw', 1.0] : ['GK_DropKick2', 1.1, 'GK_Drop_Kick', 1.0];
    const shot = kind === 'shot' || kind === 'volley';
    const big = shot || kind === 'long' || kind === 'cross' || kind === 'clear' || apex > 1.5;
    if (running && !rs) return ['Strike_Run', big ? 0.8 : 0.6, 'Kick_Soccerball', 0.45];
    return [big ? 'Strike' : 'Soccer_Pass', big ? 0.8 : 0.6, 'Kick_Soccerball', 0.45];
  }
  // starts each action's clip early enough that the contact frame (foot on the ball, gloves on the ball) lands on the
  // action's exact moment; replaces the guesses from possession changes when the server sends actions
  // V20: throw-in — the ball is in the taker's hands while he winds up (it used to sit at his feet), leaves them at the
  // release and blends onto the engine's flight in the first moments
  const _hA = new THREE.Vector3(), _hB = new THREE.Vector3();
  function handsMid(p) {
    const Hn = p.hands ||= [p.model.getObjectByName('mixamorig5LeftHand'), p.model.getObjectByName('mixamorig5RightHand')];
    if (!Hn[0] || !Hn[1]) return null;
    p.holder.updateMatrixWorld(true);
    Hn[0].getWorldPosition(_hA); Hn[1].getWorldPosition(_hB);
    return _hA.add(_hB).multiplyScalar(0.5);
  }
  // V20: every ball move keeps aiming at its contact — the clip speeds up or slows down a little so the foot (or the
  // hands) meet the ball exactly when the engine plays it, whatever the game speed or the frame rate
  function syncContacts() {
    if (!st.hasActs || st.free || st.paused) return;
    const rate = Math.max(1, st.hz * (st.slow || 1)), base = clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2);
    for (const p of st.players) {
      const y = p.sync; if (!y) continue;
      const r = roleOf(p);
      if (p.cur !== y.name || r === 'G' || (r === 'D' && !(OVER_LEGS.has(y.name) && y.name !== 'Strike_Run'))) { p.sync = null; continue; }     // keeper and defenders time their own
      const act = p.A[y.name], remain = (y.t - st.playhead) / rate;
      if (remain <= 0.03 || act.time >= y.contact) { if (window.__rfSync) window.__rfSync.push([y.name, +(act.time - y.contact).toFixed(2), +remain.toFixed(2)]); act.timeScale = base; p.sync = null; continue; }
      act.timeScale = clamp((y.contact - act.time) / remain, 0.45, 3);
    }
  }
  // V20: a throw-in flies — the engine rolls a short throw along the grass, here it leaves the hands above the head
  // and drops to the receiver's feet (picture only; the engine's ball is the same on the ground)
  function throwArc(t, owner) {
    if (owner >= 0) return null;
    const a = actAt(t); if (!a || a[A_KIND] !== 'throw' || (a[A_APEX] || 0) >= 5) return null;
    const dt = (t - actTime(a)) * ENGINE_DT; if (dt < 0) return null;
    const d = Math.hypot(a[A_X1] - a[A_X0], a[A_Y1] - a[A_Y0]) / 10, v = Math.max(7, (a[10] || 0) / 10);
    const T = clamp(d / v * 1.1, 0.45, 0.9), h0 = 1.6, vz = (GRAVITY / 2 * T * T - h0) / T;
    if (dt > T) return null;
    return Math.max(0, h0 + vz * dt - GRAVITY / 2 * dt * dt);
  }
  function throwHold(dt) {
    if (!st.hasActs || st.free || st.rp || st.playhead == null) { dropThrow(); return; }
    const rate = Math.max(1, st.hz * (st.slow || 1));
    let h = st.thr;
    if (h && (!h.p.holder.visible || (h.t != null && h.t - st.playhead > rate * 4))) { dropThrow(); h = null; }   // a jump in the picture
    // the throw as soon as the engine's action is in sight
    if (!h || h.t == null) for (const a of actsBetween(st.playhead, st.playhead + rate * 2.4)) {
      if (a[A_KIND] !== 'throw' && a[A_RS] !== 'throw') continue;
      const p = st.players[a[A_P]];
      if (p && !p.gk && p.holder.visible && (p.cur || '').startsWith('Throw_In') && p.pos.distanceTo(st.prevBall) < 4) {
        if (h && h.p !== p) dropThrow();
        h = st.thr = { p, t: actTime(a), k: h && h.p === p ? h.k : 0, off: null, tx: toX(a[A_X1] / 10), tz: toZ(a[A_Y1] / 10), yaw: p.yaw };
      }
      break;
    }
    // before that: the ball lies still on the touchline and a player has come to stand over it — he picks it up and
    // waits with it in his hands (the first pose of the throw), looking into the pitch
    const eb = st.prevBall, onLine = eb && Math.abs(eb.z) > H / 2 - 0.9 && Math.abs(eb.x) < W / 2 - 2 && eb.y < 0.3 && ballV.length() < 0.4;
    if (!h && onLine) {
      let best = null, bd = 1.5;
      for (const q of st.players) { if (q.gk || !q.holder.visible) continue; const d = Math.hypot(q.pos.x - eb.x, q.pos.z - eb.z); if (d < bd) { bd = d; best = q; } }
      if (best && best.vel.length() < 0.7 && best.busy <= 0 && best.A.Throw_In) { st.thrWait = st.thrWho === best ? (st.thrWait || 0) + dt : 0; st.thrWho = best; if (st.thrWait > 0.25) { h = st.thr = { p: best, t: null, k: 0, off: null }; st.thrWait = 0; } }
      else st.thrWait = 0;
    }
    if (!h) return;
    if (h.t == null) {                                                   // waiting with the ball
      if (!onLine || h.p.vel.length() > 1.5) { dropThrow(); return; }
      const p = h.p, c = p.A.Throw_In;
      if (p.cur !== 'Throw_In') { play(p, 'Throw_In', 0.2); p.lock = null; }
      c.paused = true; c.time = 0; p.busy = 0.25;
      const want = eb.z > 0 ? Math.PI : 0, d = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw));
      if (p.legs) { p.aim = want; p.aimIn = 1.2; p.aimT = st.playhead; }   // V23: he turns with his feet (steer in legs.js)
      else { p.yaw += d * Math.min(1, dt * 6); p.holder.rotation.y = p.yaw; }
    }
    if (h.t != null && h.p.legs) { const p = h.p; if (p.aim == null && h.t > st.playhead) { p.aim = Math.atan2(h.tx - p.pos.x, h.tz - p.pos.z); p.aimIn = (h.t - st.playhead) / rate; p.aimT = h.t; } }
    else if (h.t != null) {                                              // the throw: he faces where he throws, all the way through
      const want = Math.atan2(h.tx - h.p.pos.x, h.tz - h.p.pos.z), d = Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw));
      h.yaw += d * Math.min(1, dt * 9); h.p.yaw = h.yaw; h.p.lastYaw = h.yaw; h.p.holder.rotation.y = h.yaw;
    }
    const hp = handsMid(h.p); if (!hp) { dropThrow(); return; }
    const until = h.t == null ? 1 : h.t - st.playhead;
    if (until > 0) { h.k = Math.min(1, h.k + dt * 4); const k = h.k * h.k * (3 - 2 * h.k); ball.position.lerp(hp, k); }
    else {
      h.off ||= hp.clone().sub(ball.position);
      const k = 1 + until / (rate * 0.3);                                 // 0.3 s to join the flight
      if (k <= 0) { st.thr = null; return; }
      ball.position.addScaledVector(h.off, k * k);
    }
    blob.position.set(ball.position.x, 0.012, ball.position.z);
    if (window.__rfThr) { window.__rfThrP = h.p.holder; window.__rfThr.push([h.t == null ? 'wait' : +(until / rate).toFixed(2), +ball.position.y.toFixed(2), h.p.cur, +h.p.A[h.p.cur].time.toFixed(2), +(Math.cos(h.p.holder.rotation.y) * -Math.sign(h.p.pos.z)).toFixed(2), +h.p.pos.z.toFixed(1), h.tz != null ? +h.tz.toFixed(1) : 0]); }
  }
  function dropThrow() {
    const h = st.thr; st.thr = null; if (!h) return;
    if (h.t == null && h.p.cur === 'Throw_In') { h.p.A.Throw_In.paused = false; h.p.busy = 0; }
  }
  const dirOf = a => a[A_X1] !== a[A_X0] || a[A_Y1] !== a[A_Y0] ? Math.atan2(a[A_X1] - a[A_X0], a[A_Y1] - a[A_Y0]) : null;
  // V23: ball moves for which he takes his place by the ball (motion() in legs.js): planted, or on the line of it in stride
  const PLANTED = new Set(['Stab', 'Pass_Short', 'Pass_Short_L', 'Pass_Run', 'Pass_Run_L', 'Strike_Run', 'Soccer_Pass', 'Strike', 'Kick_Soccerball', 'Receive_Ball', 'Chest', 'Knee_Ball', 'Trap_C', 'Trap_D', 'Header_Stand', 'Header_Nod', 'Volley', 'Tackle_Stand', 'Poke', 'D_Poke', 'D_Block', 'Header_Jump']);
  const DOWN = new Set(['Fall_Flat', 'Tripping', 'SweepFall', 'KnockedDown', 'Trip', 'Injured_Down', 'Stand_Up']);
  function planActions() {
    const rate = Math.max(1, st.hz * (st.slow || 1));                 // match ticks per real second right now
    const ts = clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2);
    // test helper (window.__rfActWhy = {}): why an action did or did not start its clip
    const why = r => { if (window.__rfActWhy) window.__rfActWhy[r] = (window.__rfActWhy[r] || 0) + 1; };
    // V23: the second man of a duel takes off out of whatever he is doing, just before the ball is there (he used to crouch for it a second ahead, sliding)
    const du = st.duel, dc = CONTACT.Header_Run ?? 0.23, dq = du && (du.t - st.playhead) / rate * ts;
    if (du && (dq < dc - 0.2 || dq > 2.5)) st.duel = null;
    else if (du && dq <= dc) {
      const q = du.q; st.duel = null;
      if (q.holder.visible && (q.busy <= 0 || !ACTION_CLIPS.has(q.cur)) && !DOWN.has(q.cur) && q.pos.distanceTo(du.p.pos) < 2.5 && oneShot(q, 'Header_Run', 0.57)) { q.A.Header_Run.time = Math.max(0, dc - dq); q.sync = null; }
    }
    for (const a of actsBetween(st.playhead - 1, st.playhead + rate * 2)) {
      const key = actKey(a); if (st.actDone.has(key)) continue;
      const p = st.players[a[A_P]], clip = p && p.holder.visible ? clipForAct(p, a) : null;
      if (!clip) { st.actDone.add(key); why('semclip:' + a[A_KIND]); continue; }
      const name = p.A[clip[0]] ? clip[0] : p.A[clip[2]] ? clip[2] : null;
      if (!name) { st.actDone.add(key); why('semanim:' + clip[0]); continue; }
      const contact = (name === clip[0] && clip[4] != null ? clip[4] : null) ?? CONTACT[name] ?? ACT_CONTACT[name] ?? 0.2, until = (visTime(a) - st.playhead) / rate;   // V18: clip[4] = contact from the position module
      // V22: nobody plays the ball lying on the grass (a fouled man taking the free kick himself popped from the ground
      // into the kick): he gets up first, quicker when the kick is near, and the kick waits for it
      if (p.busy > 0 && DOWN.has(p.cur) && until > -0.1) {
        const up = p.A.Stand_Up, room = Math.max(0.25, until - contact / ts - 0.05);
        if (p.cur !== 'Stand_Up' && up && room < up.getClip().duration * 0.85 / ts + p.busy) { play(p, 'Stand_Up', 0.15); up.timeScale = ts; p.busy = up.getClip().duration * 0.85 / ts; }
        if (p.cur === 'Stand_Up') { const left = up.getClip().duration * 0.85 - up.time; if (left > 0) { up.timeScale = clamp(left / room, up.timeScale, 2.6); p.busy = Math.min(p.busy, left / up.timeScale); } }
        continue;
      }
      // V23: on the run his steps are fitted to the touch (stepLegs), and the body opens to where the ball will go (steer)
      if (p.legs && until > 0 && OVER_LEGS.has(name)) {
        if (until < 1.3 && !p.stride) { p.stride = until * rate * ENGINE_DT; p.strideFoot = name.endsWith('_L') ? 0.5 : 0; }
        if (until < 0.55 + 0.5 * (p.mot.held ? 1 : 0) && p.aim == null && KICK_KINDS.has(a[A_KIND]) && LEG_CLIPS.has(p.cur)) { p.aim = dirOf(a); p.aimIn = until; p.aimT = visTime(a); }
      }
      if (until * ts > contact) continue;                                // not yet: the wind-up starts later
      if ((a[A_KIND] === 'throw' || a[A_RS] === 'throw') && until > 0.3 && st.prevBall && Math.hypot(p.pos.x - st.prevBall.x, p.pos.z - st.prevBall.z) > 1.5) continue;   // V20: still running to the line — no throwing pose on the move
      st.actDone.add(key);
      if (until < -0.25) { why('passou'); continue; }                     // already past (a jump in the picture)
      const urgent = a[A_KIND] === 'save' || a[A_KIND] === 'tackle';
      // V22: a second tackle while he is still sliding from the first cut the slide at its contact (he popped up into a
      // standing tackle): the slide plays out
      if (a[A_KIND] === 'tackle' && p.busy > 0.25 && (p.cur === 'Slide_Tackle' || p.cur === 'Soccer_Tackle')) { why('desliza'); continue; }
      // still finishing the last ball move (one-touch play); a run flourish (burst, stop, turn) gives way to the kick
      if (!urgent && p.busy > Math.max(0, until) * 0.5 && ACTION_CLIPS.has(p.cur)) { why('ocupado:' + p.cur); continue; }
      if (!oneShot(p, name, name === clip[0] ? clip[1] : clip[3])) { why('falhou'); continue; }
      why('ok');
      p.A[name].time = Math.max(0, contact - Math.max(0, until) * ts);
      p.busy += Math.max(0, until);
      // V23: in stride the swing is over soon after the ball has gone; planted, he stands still for the contact
      if (p.legs && (name === 'Strike' || name === 'Soccer_Pass')) p.busy = Math.min(p.busy, Math.max(0, until) + 0.58 / ts);   // the leg is down again: on he goes
      if (p.legs) { if (OVER_LEGS.has(name)) p.busy = Math.max(0, until) + overTail(name) / ts; if (PLANTED.has(name) && !p.sp) { const B = name === 'Stab' && a.vb || { x: a[A_X0] / 10, y: a[A_Y0] / 10 }, bx = toX(B.x), bz = toZ(B.y); p.plant = { t: visTime(a), rate: rate * ENGINE_DT, c: contact, dir: name === 'Stab' ? Math.atan2(bx - p.pos.x, bz - p.pos.z) : KICK_KINDS.has(a[A_KIND]) ? dirOf(a) : null, bx, bz }; } if (OVER_LEGS.has(name) && KICK_KINDS.has(a[A_KIND])) { p.aim = dirOf(a); p.aimIn = Math.max(0, until); p.aimT = visTime(a); } }
      if (KICK_KINDS.has(a[A_KIND])) p.kickPlanned = a[A_TICK];
      p.sync = { name, contact, t: visTime(a), dir: KICK_KINDS.has(a[A_KIND]) ? dirOf(a) : null };
      if (a[A_KIND] === 'save') st.dived.add(a[A_TICK]);                // the moment's own keeper reaction is not needed
      // V22: an aerial duel is two men going up: the nearest opponent within reach jumps with him (he just does not get it)
      if (a[A_KIND] === 'header' && (name === 'Header_Jump' || name === 'Header_Run' || name === 'Soccer_Header')) {
        let q = null, qd = 2.2;
        for (const o of st.players) { if (o.side === p.side || o.gk || !o.holder.visible) continue; const d = o.pos.distanceTo(p.pos); if (d < qd) { qd = d; q = o; } }
        if (q) st.duel = { q, p, t: visTime(a) + 0.05 * rate };           // a touch late
      }
      if (window.__rfActs) (window.__rfActs[a[A_KIND] + '>' + name] = (window.__rfActs[a[A_KIND] + '>' + name] || 0) + 1);
    }
  }
  // V22: a header the engine plays with the ball already down at knee height (a cross settled where it lands): the
  // picture holds the ball up to the head for the touch (a.headAt, set with the header clip in anim3d/outfield.js) and
  // lets it drop back onto the engine's path in the moments after — a header down at goal. The same for a header the
  // engine gives to a man standing metres from the ball: its path bends to him (a.pull). Picture only.
  const _hl = { x: 0, y: 0, z: 0 };
  function headLift(t) {
    const rate = Math.max(1, st.hz * (st.slow || 1)); let any = false;
    _hl.x = _hl.y = _hl.z = 0;
    for (const a of actsBetween(t - rate * 0.35, t + rate * 0.7)) {
      if (a[A_KIND] !== 'header' || (a.headAt == null && !a.pull)) continue;
      const u = (visTime(a) - t) / rate, w0 = clamp(u >= 0 ? 1 - u / 0.7 : 1 + u / 0.3, 0, 1), w = w0 * w0 * (3 - 2 * w0);
      if (w <= 0 || any) continue;
      any = true;
      if (a.headAt != null) _hl.y = Math.max(0, a.headAt - a.headZ) * w;
      if (a.pull) { _hl.x = a.pull.x * w; _hl.z = a.pull.y * w; }
    }
    return any ? _hl : null;
  }
  // height of a lofted ball on its arc. The engine integrates z with vz -= g·dt; z += vz·dt every 0.1 s, so after
  // k ticks z = z0 + vz·k·dt − g·dt²·k(k+1)/2: the same curve, here with a fractional k, passes through every frame
  // and gives a smooth parabola between them. vz comes from the action's apex. Returns null when the frames rule.
  function arcHeight(t, frameZ, owner) {
    if (owner >= 0) return null;
    const a = actAt(t); if (!a || !FLIGHT_KINDS.has(a[A_KIND])) return null;
    const apex = (a[A_APEX] || 0) / 10; if (apex < 0.5) return null;
    const f = a[A_F] || 0, start = f === 0 ? a[A_TICK] - 1 : a[A_TICK];   // decision before the step (kick) or touch after it
    let z0;
    if (f === 0) z0 = a[A_KIND] === 'shot' || a[A_KIND] === 'volley' || a[A_KIND] === 'pen' ? 0.15 : 0.2;
    else { const s0 = sample(start); if (!s0) return null; z0 = s0.a[4] / 10; }
    if (apex <= z0) return null;
    const vz = Math.sqrt(2 * GRAVITY * (apex - z0)), k = t - start;
    if (k < 0) return null;
    const z = z0 + vz * k * ENGINE_DT - GRAVITY * ENGINE_DT * ENGINE_DT * k * (k + 1) / 2;
    if (z <= 0) return null;                                             // landed
    return lerp(z, frameZ, clamp((Math.abs(z - frameZ) - 0.6) / 0.6, 0, 1));   // V23: over to the frames when they show something else (it dropped 1.2 m in one picture)
  }

  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3(), ballV = new THREE.Vector3();
  function endReplay() {
    const r = st.rp; if (!r) return;
    st.rp = null; st.camSnap = false; st.lastOwner = -1;
    offsideGraphic(null);
    for (const p of st.players) resetPlayer(p);   // V22: cut back to the match (nobody sprints across the pitch)
    // back to where the match was, then catch up a little faster: jumping ahead could skip a goal
    st.playhead = Math.max(st.frames[0]?.[0] || 0, r.resume); st.catchUp = true;
    r.done?.();
  }
  function startReplay(from, to, ticksPerSec) {
    if (st.rp || !st.frames.length || from < st.frames[0][0]) return null;
    const s = sample(to); if (!s) return null;
    const gx = Math.sign(s.a[2] / 10 - W / 2) || 1;
    for (const a of actsBetween(from - 1, to + 1)) st.actDone.delete(actKey(a));
    for (const t of [...st.dived]) if (t >= from - 5 && t <= to + 5) st.dived.delete(t);
    st.rp = { from, to, gx, ticksPerSec, speed: 0.8, slowSpeed: 0.45, slowFrom: Math.round(ticksPerSec * 1.6), resume: st.playhead ?? to };
    const z = tightOnside(from, to);   // V22: "onside" graphic on the pass, inside the goal replay
    if (z) { st.rp.stop = z; st.rp.cam = { x: (toX(z.data.line / 10) + toX(z.data.ax / 10)) / 2, z: clamp(toZ(z.data.ay / 10) * 0.6, -14, 14) }; }
    for (const p of st.players) resetPlayer(p);   // V23: a cut both ways: everybody used to slide to his place for a moment
    st.playhead = from; st.camSnap = false; st.lastOwner = -1;
    return new Promise(res => { st.rp.done = res; });
  }
  // V22 test hook (window.__rfForceOffside = 1): an offside moment made from the picture on screen, when somebody of the
  // side with the ball stands beyond the second-last opponent. Play itself goes on: it only exercises flag, caption and replay.
  function forceOffside() {
    const s0 = sample(Math.floor(st.playhead ?? -1)); if (!s0 || st.rp) return;
    const f = s0.a, X = i => f[IDX0 + 2 * i], own = f[5] >= 0 ? f[5] : st.lastOwner, side = st.roster[own]?.s;
    if (side == null) return;
    const on = i => st.roster[i] && X(i) > -90, idx = [...Array(Math.min(22, (f.length - IDX0) / 2)).keys()].filter(on);
    const gk = idx.find(i => st.roster[i].s !== side && st.roster[i].pos === 'G'); if (gk == null) return;
    const dir = X(gk) > W * 5 ? 1 : -1, opp = idx.filter(i => st.roster[i].s !== side).sort((a, b) => (X(b) - X(a)) * dir);
    const line = dir > 0 ? Math.max(X(opp[1]), W * 5) : Math.min(X(opp[1]), W * 5);
    const att = idx.filter(i => st.roster[i].s === side && i !== own && (X(i) - line) * dir >= 1).sort((a, b) => (X(a) - X(b)) * dir)[0];
    if (att == null) return;
    const mo = { tick: f[0] + 1, res: 'offside', text: `Fora de jogo de ${st.roster[att].nm}.`, pid: st.roster[att].id,
      off: { line, ax: X(att), ay: f[IDX0 + 2 * att + 1], def: opp[1], att, pas: own, dir, m: (X(att) - line) * dir } };
    st.moments.push(mo); (window.__rfForced ||= []).push(mo);
  }
  // V22: a one-tick step of 1.5–8 m in player i's frames within the next ticks -> where to draw him now ([x, z] world
  // metres), or null. The step is spread over the ticks before it (about 9 m/s); during the step's own tick he is there.
  function stepAhead(i, a, b, lo) {
    const fs = st.frames, kx = IDX0 + 2 * i, ky = kx + 1;
    if (fs[lo] !== a) return null;
    for (let k = lo; k < fs.length - 1 && k < lo + 9; k++) {
      const f0 = fs[k], f1 = fs[k + 1]; if (f1[0] !== f0[0] + 1 || f0[kx] <= -90 || f1[kx] <= -90) return null;
      const jx = (f1[kx] - f0[kx]) / 10, jz = (f1[ky] - f0[ky]) / 10, D = Math.hypot(jx, jz);
      if (D < 1.5) continue;
      if (D > 8) return null;
      { let far = 0; for (let q = IDX0; q < f0.length - 1; q += 2) if (f0[q] > -90 && f1[q] > -90 && Math.hypot(f1[q] - f0[q], f1[q + 1] - f0[q + 1]) > 30) far++; if (far >= 8) return null; }   // everybody at once: a cut (see stepMatch)
      if (k === lo && b === f1) return [toX(f1[kx] / 10), toZ(f1[ky] / 10)];         // the step's own tick: already there
      const T = clamp(D / 0.9, 2, 8), w = clamp(1 - (f0[0] - st.playhead) / T, 0, 1);
      if (w <= 0) return null;
      const t = clamp((st.playhead - a[0]) / Math.max(1, b[0] - a[0]), 0, 1), L = q => (a[q] + (b[q] - a[q]) * t) / 10;
      return [toX(L(kx)) + jx * w, toZ(L(ky)) + jz * w];
    }
    return null;
  }
  // V23: the frame after a hole in the stream, if the picture is about to run into one
  function holeAhead(t) {
    const fs = st.frames; let i = fs.length - 1; while (i > 0 && fs[i][0] > t) i--;
    const b = fs[i + 1]; return b && b[0] - fs[i][0] > 4 ? b[0] : null;
  }
  // V23: a clean cut to another moment, like the television's: everybody is where he should be, nobody slides there
  function cutTo(t) {
    st.playhead = t; st.catchUp = false; st.pace = 1; st.camSnap = false; st.lastScore = null; st.lastOwner = -1; st.prevBall = null; st.thr = null;
    for (const p of st.players) resetPlayer(p);
    const el = renderer.domElement; el.style.transition = 'none'; el.style.opacity = '0'; void el.offsetWidth; el.style.transition = 'opacity .3s'; el.style.opacity = '1';
  }
  function resetPlayer(p) { p.seen = false; p.vel.set(0, 0, 0); p.busy = 0; p.lock = null; p.sync = null; p.kickPlanned = null; p.walkOff = null; p.scene = null; }
  function stepMatch(dt, now) {
    const latest = latestTick();
    const target = latest - DELAY * st.hz;
    // slow motion around shots: the shot and its outcome are shown close to real time, whatever the game speed
    const SH = st.hz / 10, near = st.playhead !== null && st.moments.some(mo => mo.res && !NOT_SHOT.has(mo.res) && st.playhead > mo.tick - 14 && st.playhead < mo.tick + 9);
    st.slow = lerp(st.slow || 1, near && !st.free ? clamp(1.25 / SH, 0.3, 1) : 1, Math.min(1, dt * 6));
    if (window.__rfForceOffside) { window.__rfForceOffside = 0; forceOffside(); }
    if (st.rp?.stop?.on) {   // V22: freeze frame of the offside graphic: nothing moves until it has been read
      const r = st.rp, z = r.stop;
      if (!z.shown) { z.shown = true; offsideGraphic(z.data); }
      z.hold -= st.playDt ?? dt;
      if (z.hold > 0 && st.frames.length && r.from >= st.frames[0][0]) return info;
      r.stop = null; offsideGraphic(null); st.camSnap = false;
      if (r.to <= z.tick) endReplay();
    }
    if (st.rp) {   // V16: goal replay — the last seconds again, slower, from behind the goal
      const r = st.rp, left = r.to - st.playhead, z = r.stop;
      const sp = r.ticksPerSec * (left < r.slowFrom ? r.slowSpeed : r.speed);
      st.slow = sp / st.hz;   // animations time their kicks from hz × slow, so they stay in step with the replay speed
      st.playhead += (st.playDt ?? dt) * sp;
      if (!st.frames.length || r.from < st.frames[0][0]) endReplay();
      else if (z && st.playhead >= z.tick) { st.playhead = z.tick; z.on = true; st.camSnap = false; }   // V22: this frame is drawn once more, exactly on the pass, then held
      else if (st.playhead >= r.to) endReplay();
    }
    else if (st.paused) { /* replay seek */ }
    else if (st.free) st.playhead += (st.playDt ?? dt) * st.hz;
    else if (st.playhead === null && st.frames[0] && st.frames[0][0] <= 2 && target - st.frames[0][0] < st.hz * 6) st.playhead = st.frames[0][0]; // opened at the start: show the kick-off
    else if (st.playhead === null) st.playhead = Math.max(st.frames[0]?.[0] || 0, target);
    else {
      // V23: behind the match (a replay, a slow moment, the speed slider moved down) the picture plays faster until it is
      // back; it used to jump. A real cut happens only when the frames in between do not exist or nobody was looking
      const lag = target - st.playhead, first = st.frames[0]?.[0] || 0, hole = st.playhead < first - 1 ? first : holeAhead(st.playhead);
      if (hole != null || lag > st.hz * 45 || st.playhead > latest + 2 || (now < (st.wakeT || 0) && lag > st.hz * 5)) {
        if (window.__rfSlide) (window.__rfSlide.snaps ||= []).push([Math.round(st.playhead), Math.round(target), latest, st.hz]);
        cutTo(hole != null && lag < st.hz * 45 ? hole : Math.max(first, target));
      } else {
        if (lag > st.hz * 3) st.catchUp = true; else if (lag < st.hz * 0.8) st.catchUp = false;
        const k = st.slow < 0.98 ? st.slow : st.catchUp ? clamp(1.3 + lag / (st.hz * 14), 1.3, 2) : clamp(1 + lag / (st.hz * 4), 0.85, 1.25);
        st.pace = lerp(st.pace ?? 1, k, Math.min(1, dt * (k < (st.pace ?? 1) ? 8 : 3)));
        // running out of frames (a hiccup, half-time): ease to a stop instead of freezing in mid-stride
        const room = clamp((latest - st.playhead) / (st.hz * 0.5), 0.25, 1);
        st.playhead = Math.min(latest, st.playhead + (st.playDt ?? dt) * st.hz * st.pace * room);
      }
    }
    while (st.rosterQ?.length && st.rosterQ[0][0] <= st.playhead) { const [, r, sig] = st.rosterQ.shift(); st.roster = r; st.rosterSig = sig; applyLooks(); }
    const s = sample(st.playhead);
    if (!s) return null;
    const { a, b, t } = s, L = k => (a[k] + (b[k] - a[k]) * t) / 10;
    const owner = t < 0.5 ? a[5] : b[5];
    const bx = L(2), by = L(3);
    let bz = L(4);
    // V16: a lofted ball follows its parabola between frames (straight lines between 10 Hz samples looked kinked)
    if (st.hasActs) { const z = arcHeight(st.playhead, bz, owner) ?? throwArc(st.playhead, owner); if (z != null) bz = z; }
    const hl = st.hasActs ? headLift(st.playhead) : null;
    if (hl) bz += hl.y;
    // ball
    const newPos = tmp.set(toX(bx), BALL_R + drawnHeight(bz), toZ(by));
    if (hl) { newPos.x += hl.x; newPos.z += hl.z; }
    let lo = st.frames.length - 1; while (lo > 0 && st.frames[lo][0] > a[0]) lo--;      // index of frame a (frames arrive in order: it is near the end)
    if (a !== b && isCut(a, b)) newPos.set(toX(a[2] / 10), BALL_R, toZ(a[3] / 10));   // V23: it does not fly to the centre circle in the tick before the second half
    // V23: from touch to touch at a dribbler's feet; a dead ball's way to its restart spot (anim3d/ball.js)
    const holder = st.paused ? null : st.players[b[5]];
    if (holder && !hl && !holder.gk && holder.seen && a !== b && !isCut(a, b)) dribbleBall(ANIM_CTX, ballDraw, holder, newPos, a, b, lo);
    else if (b[5] < 0) afterKick(ballDraw, newPos, st.playhead);
    if (st.paused || st.free) { fresh.visible = stray.visible = false; ball.visible = true; }
    if (!st.paused) ballInNet(ANIM_CTX, ballDraw, newPos, lo, st.playDt ?? dt);
    // V23: after the cut to the kick-off the ball is on the spot (the engine may put it there a moment later)
    if (scene3.spot && ((a[2] === W * 5 && a[3] === H * 5) || st.playhead > scene3.spot + st.hz * 2.5 || st.playhead < scene3.spot - 1)) scene3.spot = null;
    if (scene3.spot) newPos.set(0, BALL_R, 0);
    const sh = st.paused || st.free || scene3.spot ? null : deadBall(ANIM_CTX, ballDraw, newPos, lo, stray, fresh, st.playDt ?? dt);
    // V23: the celebration of a goal, and the cut to the kick-off after it (anim3d/celebrate.js)
    if (goalScene(ANIM_CTX, scene3, a) === 'cut') {
      for (const p of st.players) {
        resetPlayer(p); p.sp = null; p.lastReal = undefined; if (p.gest) { p.gest.act.stop(); p.gest = null; }
        const vx = b[IDX0 + 2 * p.i] - a[IDX0 + 2 * p.i], vz = b[IDX0 + 2 * p.i + 1] - a[IDX0 + 2 * p.i + 1];   // running back, or looking at the ball on the spot
        p.yaw = Math.hypot(vx, vz) > 1 ? Math.atan2(vx, vz) : Math.atan2(-toX(a[IDX0 + 2 * p.i] / 10), -toZ(a[IDX0 + 2 * p.i + 1] / 10));
      }
      ballDraw.plan = ballDraw.stray = ballDraw.net = ballDraw.eye = null; stray.visible = fresh.visible = false; ball.visible = true; scene3.spot = st.playhead; newPos.set(0, BALL_R, 0); st.prevBall = null; ballV.set(0, 0, 0);
      st.camSnap = false; BC.init = false;
      const el = renderer.domElement; el.style.transition = 'none'; el.style.opacity = '0'; void el.offsetWidth; el.style.transition = 'opacity .3s'; el.style.opacity = '1';
    } else if (scene3.on && st.playhead > scene3.t + 4) leadEye(ANIM_CTX, ballDraw, newPos, scene3.who.pos, dt);
    else ballDraw.eye = null;
    if (st.prevBall) { ballV.copy(newPos).sub(st.prevBall).divideScalar(Math.max(dt, 0.001)); spinBall(ANIM_CTX, ballDraw, ball, newPos.x - st.prevBall.x, newPos.z - st.prevBall.z, dt); }
    const ballSpeed = ballV.length();
    ball.position.copy(newPos);
    blob.position.set(newPos.x, 0.012, newPos.z); blob.scale.setScalar(1 + bz * 0.25); blob.material.opacity = clamp(0.38 - bz * 0.05, 0.1, 0.38);
    if (sh) { blob.position.set(sh.x, 0.012, sh.z); blob.scale.setScalar(1); }
    st.prevBall = (st.prevBall || new THREE.Vector3()).copy(newPos);
    // players
    stepSubs(dt);   // V23: substitutions
    const n = Math.min(22, (a.length - IDX0) / 2);
    // V22: a reset of everybody at once (the second half's kick-off) is a cut, not 22 men skating to their places
    // (in the engine's own frames: eight or more men moved over 3 m in this one tick)
    { let far = 0; for (let i = 0; i < n; i++) { const k = IDX0 + 2 * i; if (a[k] > -90 && b[k] > -90 && Math.hypot(b[k] - a[k], b[k + 1] - a[k + 1]) > 30) far++; }
      if (far >= 8) { stopScene(ANIM_CTX, scene3); for (const p of st.players) { p.seen = false; p.vel.set(0, 0, 0); } } }   // (a taker in his set-piece routine stays where the picture has him)
    // V23: outfield players are drawn on a smooth curve through the frames before and after this moment (anim3d/legs.js)
    const matchDt = clamp((st.playhead - (st.movePh ?? st.playhead)) * ENGINE_DT, 0, 1); st.movePh = st.playhead;
    const pace = st.paused || dt <= 0 ? 1 : matchDt / (dt * st.hz * (st.slow || 1) * ENGINE_DT);   // 1 = as fast as the match should run, 0 = out of frames (half-time, a hiccup)
    trackFrames(st.frames, toX, toZ); setWindow(st.frames, lo, t);
    for (let i = 0; i < n; i++) {
      const p = st.players[i]; if (!p) continue;
      const xa = a[IDX0 + 2 * i], xb = b[IDX0 + 2 * i];
      const gone = xa <= -90 || xb <= -90;
      if (gone) {
        // V22: a man sent off does not vanish where he stands: he walks to the nearest touchline, head down, and is
        // gone when he is off the pitch (picture only: for the engine he left with the card)
        const sent = p.seen && p.holder.visible && st.roster?.[i]?.off && !p.offDone && !st.rp && !st.paused && !st.free;
        const w = sent ? (p.walkOff ||= { z: (p.pos.z < 0 ? -1 : 1) * (H / 2 + 3) }) : null, dz = w ? w.z - p.pos.z : 0;
        if (!w || Math.abs(dz) < 0.1) { p.holder.visible = false; p.walkOff = null; p.offDone = !!w || p.offDone; continue; }
        const rate = Math.max(0.3, (st.hz / 10) * (st.slow || 1)), sp = 1.6 * rate;
        if (!w.on) { w.on = true; p.busy = 0; gesture(p, ANIM_CTX, 'G_Rue', 0.4); }
        p.pos.z += Math.sign(dz) * Math.min(Math.abs(dz), sp * (st.playDt ?? dt)); p.vel.set(0, 0, Math.sign(dz) * sp);
        p.holder.position.copy(p.pos); p.owner = false;
        locomotion(p, sp, dt, null); gestureStep(p, dt); bodyLean(p, dt, rate);
        continue;
      }
      p.holder.visible = true; p.walkOff = null; p.offDone = false;
      if (p.legs) {
        const rate = Math.max(0.3, (st.hz / 10) * (st.slow || 1));
        if (p.scene) sceneStep(ANIM_CTX, scene3, p, st.playDt ?? dt);   // V23: celebrating (or trudging back)
        else if (motion(p, i, st.frames, matchDt, pace, dt)) { const m = p.mot; resetPlayer(p); p.seen = true; p.yaw = Math.hypot(m.vx, m.vz) > 1 ? Math.atan2(m.vx, m.vz) : Math.atan2(newPos.x - m.x, newPos.z - m.z); }
        if (!p.scene) { const m = p.mot; p.pos.set(m.x, 0, m.z); p.vel.set(m.vx * rate, 0, m.vz * rate); }
        p.holder.position.copy(p.pos);
        p.owner = i === owner;
        locomotion(p, p.vel.length(), dt, p.scene ? p.scene.look : ball.position); gestureStep(p, dt); bodyLean(p, dt, rate);
        continue;
      }
      const nx = toX(L(IDX0 + 2 * i)), nz = toZ(L(IDX0 + 2 * i + 1));
      if (!p.seen) { p.pos.set(nx, 0, nz); p.seen = true; }
      // V14.4: the engine sometimes puts a player a few metres away in one step (keeper claiming a cross, a header,
      // a save, the taker of a restart). Run him there quickly instead of teleporting; only big resets
      // (half-time, a substitute coming on) still jump.
      const step = st.playDt ?? dt, rateNow = Math.max(0.3, (st.hz / 10) * (st.slow || 1));
      let tx = nx, tz = nz;
      // V22: ...and when such a step is coming (the frames are ~2 s ahead) he sets off before it, at a sprint, and is
      // there on time: a header was jumped for two metres from the ball, with the body still catching up
      { const j = stepAhead(i, a, b, lo); if (j) { tx = j[0]; tz = j[1]; } }
      // V23: too far to be the same man (a substitute at the halfway line): he starts there, he does not fly across the pitch
      if (Math.hypot(tx - p.pos.x, tz - p.pos.z) > 14) { resetPlayer(p); p.seen = true; p.pos.set(tx, 0, tz); }
      const gx = tx, gz = tz, gap = Math.hypot(gx - p.pos.x, gz - p.pos.z), maxRun = 10.5 * rateNow * step + 0.05;
      if (gap > maxRun && gap < 14) { const k = Math.max(maxRun * 1.6, gap * Math.min(1, step * 9)) / gap; if (k < 1) { tx = p.pos.x + (gx - p.pos.x) * k; tz = p.pos.z + (gz - p.pos.z) * k; } }
      const vx = (tx - p.pos.x) / Math.max(step, 0.001), vz = (tz - p.pos.z) / Math.max(step, 0.001);
      p.vel.lerp(tmp.set(vx, 0, vz), Math.min(1, dt * 8));
      p.pos.set(tx, 0, tz); p.holder.position.copy(p.pos);
      p.owner = i === owner;
      locomotion(p, p.vel.length(), dt, ball.position);
      gestureStep(p, dt);
      if (window.__rfSlide) slideCheck(p, p.vel.length());
      bodyLean(p, dt, rateNow);
    }
    if (st.hasActs && !st.paused && !st.free) planActions();
    else if (owner >= 0 && !st.paused && !st.free) planKick(owner);
    // actions derived from possession changes and ball speed
    if (owner !== st.lastOwner) {
      const prev = st.players[st.lastOwner], next = st.players[owner];
      if (prev && (owner < 0 || (next && next.side === prev.side))) {
        // ball left the player: pass, cross or shot (header if it was in the air near the head). Usually the kick was
        // already started a moment earlier (see planKick below) so the foot meets the ball now; if not, start it here.
        const planned = prev.kickPlanned != null && Math.abs(prev.kickPlanned - st.playhead) < st.hz * 0.8;
        prev.kickPlanned = null;
        // test helper (window.__rfKick = []): how far the kick animation is from its contact frame when the ball leaves
        if (window.__rfKick && planned && CONTACT[prev.cur] != null) window.__rfKick.push([prev.cur, +(prev.A[prev.cur].time - CONTACT[prev.cur]).toFixed(3)]);
        else if (window.__rfKick) window.__rfKick.push(['tarde', 0]);
        if (!planned && !st.hasActs) { const k = kickFor(prev, bx, by, bz, ballSpeed / Math.max(0.3, (st.hz / 10) * (st.slow || 1))); if (k && !oneShot(prev, k[0], k[1])) oneShot(prev, k[2], k[3]); }
      }
      // without the engine's actions (older server) tackles, catches and throw-ins are guessed from possession changes
      if (!st.hasActs) {
        if (prev && next && next.side !== prev.side && next.pos.distanceTo(prev.pos) < 2.2 && !next.gk) { if (!(Math.random() < 0.3 && oneShot(next, 'Slide_Tackle', 1.2))) oneShot(next, 'Soccer_Tackle', 1.0); }
        if (next?.gk && next.busy <= 0 && bz > 0.4 && ballSpeed > 8) oneShot(next, bz > 1.8 && next.vel.length() > 2 ? 'GK_Catch_Run' : bz > 1.4 ? 'GK_Catch_Stand' : 'Goalkeeper_Catch', 1.2);
        // throw-in: the new owner stands on the touchline with the ball still
        if (next && !next.gk && (by < 0.8 || by > H - 0.8)) next.throwIn = true;
      }
      st.lastOwner = owner;
    }
    const ownerP = st.players[owner];
    ring.visible = !!ownerP && ownerP.holder.visible;
    if (ownerP) ring.position.set(ownerP.pos.x, 0.02, ownerP.pos.z);
    if (ownerP?.throwIn && ballSpeed < 1) { oneShot(ownerP, 'Throw_In', 1.6); ownerP.throwIn = false; }
    // the keeper reacts a little before the ball arrives: dive left/right, block, catch or scoop
    for (const mo of st.moments) {
      if ((mo.res !== 'save' && mo.res !== 'goal') || st.dived.has(mo.tick) || st.playhead < mo.tick - 4 || st.playhead > mo.tick + 2) continue;
      if (st.hasActs && mo.res === 'save' && st.acts.some(a => a[A_KIND] === 'save' && Math.abs(a[A_TICK] - mo.tick) <= 1)) continue;
      st.dived.add(mo.tick);
      keeperReact(mo);
    }
    // moments from the engine (save, goal, wide, over, block)
    for (const mo of st.moments) {
      const booking = mo.res === 'card' || mo.res === 'red';
      if (!mo.res || st.shownMoment.has(mo.tick + mo.res) || mo.tick > st.playhead || mo.tick < st.playhead - 30) continue;
      st.shownMoment.add(mo.tick + mo.res);
      if (mo.res === 'offside') {
        const k = st.roster.findIndex(r => r.id === mo.pid), at = k >= 0 ? st.players[k].pos : ball.position;
        raiseFlag(at.x);
        st.offCall = { tick: mo.tick }; refAct('Ref_Point', 10, at.clone());   // V22: the referee stops play and points to the spot
      }
      const who = mo.pid ? st.players[st.roster.findIndex(r => r.id === mo.pid)] : null;
      if (mo.res === 'foul' && who) {
        { const falls = ['Tripping', 'Fall_Flat', 'SweepFall', 'KnockedDown'].filter(n => who.A[n]), n = falls[Math.floor(Math.random() * falls.length)] || 'Fall_Flat';
          if (!oneShot(who, n, 2.0)) oneShot(who, 'Fall_Flat', 2.0);
          // V21: the engine keeps him down for ~3.4 match seconds: the fall takes the same match time at any game speed
          // (he was running: without this the leftover speed cancelled the fall and he stayed on his feet)
          const fa = who.A[who.cur]; if (fa && who.busy > 0) { fa.timeScale = clamp((st.hz / 10) * (st.slow || 1), 1, 2.2); who.busy = 2.0 / fa.timeScale; who.vel.set(0, 0, 0); } }
        // the player who made the foul went to ground with a slide tackle, the referee points to the spot
        const foe = st.players.filter(q => q.side !== who.side && !q.gk && q.holder.visible).sort((x, y) => x.pos.distanceTo(who.pos) - y.pos.distanceTo(who.pos))[0];
        if (foe && foe.pos.distanceTo(who.pos) < 3 && !st.hasActs) oneShot(foe, 'Slide_Tackle', 1.3); // with actions the tackle already played
        // V21: the referee's part (run to the spot, point, card) is played by stepOfficials; a card given for this
        // foul (same tick) is shown a moment later, once he has got there
        const bk = st.moments.find(x => (x.res === 'card' || x.res === 'red') && x.tick === mo.tick);
        const bp = bk ? st.players[st.roster.findIndex(r => r.id === bk.pid)] : null;
        st.foul = { tick: mo.tick, x: who.pos.x, z: who.pos.z, spot: who.pos.clone(), card: bp || null, colour: bk?.res === 'red' ? 0xd81e1e : 0xffd400 };
      }
      if (booking && who) {
        // the referee shows it when he has got to the spot (stepOfficials); a card with no foul scene comes at once
        who.booked = { argue: mo.res === 'red' || mo.tick % 3 !== 0 };
        if (!st.foul || st.foul.tick !== mo.tick || st.foul.card !== who) { refAct('Ref_Card', 24, who.pos, mo.res === 'red' ? 0xd81e1e : 0xffd400); if (who.booked.argue) oneShot(who, 'Arguing', 2.6); who.booked = null; }
      }
      // V22: reactions that do not need him to stand still (gestures over the run): the scorer's arms go up; a shot
      // wide, over, saved or blocked: hands to the head, and the nearest team-mates cannot believe it; offside: "what?";
      // the man who gave the foul away spreads his arms when no card comes
      if (who && !st.rp && !who.gk) {
        if (mo.res === 'goal') { st.scored = { p: who, t: st.playhead }; gesture(who, ANIM_CTX, 'G_ArmsUp', 0.1); }
        else if (mo.res === 'wide' || mo.res === 'over' || mo.res === 'save' || mo.res === 'block') {
          gesture(who, ANIM_CTX, mo.res === 'save' || mo.res === 'block' ? (mo.tick % 2 ? 'G_HandsHead' : 'G_What') : (mo.tick % 3 ? 'G_HandsHead' : 'G_Rue'), 0.35);
          if (mo.res !== 'block') st.players.filter(q => q !== who && q.side === who.side && !q.gk && q.holder.visible && q.pos.distanceTo(who.pos) < 22).sort((x, y) => x.pos.distanceTo(who.pos) - y.pos.distanceTo(who.pos)).slice(0, 2)
            .forEach((q, k) => gesture(q, ANIM_CTX, k ? 'G_What' : 'G_HandsHead', 0.55 + k * 0.3));
        } else if (mo.res === 'offside') gesture(who, ANIM_CTX, 'G_What', 0.4);
        else if (mo.res === 'foul' && !st.moments.some(x => (x.res === 'card' || x.res === 'red') && x.tick === mo.tick) && mo.tick % 2) {
          const foe = st.players.filter(q => q.side !== who.side && !q.gk && q.holder.visible).sort((x, y) => x.pos.distanceTo(who.pos) - y.pos.distanceTo(who.pos))[0];
          if (foe && foe.pos.distanceTo(who.pos) < 4) gesture(foe, ANIM_CTX, 'G_What', 0.9);
        }
      }
      if (mo.res === 'injury' && who) { if (!oneShot(who, 'Fall_Flat', 4.0)) oneShot(who, 'Injured_Down', 3.8); } // V19: Injured_Down keeps the hips at standing height (he floated) — fall to the grass and stay down
      opts.onMoment?.(mo);
    }
    syncContacts();
    for (const p of st.players) { if (p.legs) { if (p.plant && LEG_CLIPS.has(p.cur)) p.plant = null; freeFeet(p); p.mixer.update(dt); if (p.holder.visible) plantFeet(THREE, p, dt); } else { freeFeet(p); p.mixer.update(dt); if (p.holder.visible) plantKeeper(THREE, p, dt, Math.max(0.3, (st.hz / 10) * (st.slow || 1)), 1 / (1 + (p.A.Trot_Base?.getEffectiveWeight() || 0))); } }   // V24: his feet too
    throwHold(dt);
    if (fresh.visible && st.thr) fresh.position.lerp(ball.position, st.thr.k);   // V23: the new ball goes straight to the thrower's hands
    stepOfficials(dt);
    // goal celebration
    const hg = a[6], ag = a[7];
    if (st.lastScore && (hg > st.lastScore[0] || ag > st.lastScore[1])) {
      const scorer = hg > st.lastScore[0] ? 0 : 1;
      // V22: the engine runs most of them back for the kick-off at once: a standing clip only for those who stand,
      // the others celebrate (or hang their heads) on the move — arms up as they run, not all at the same moment
      const rate = Math.max(0.3, (st.hz / 10) * (st.slow || 1));
      if (!st.rp) for (const p of st.players) if (!p.gk && p.holder.visible && p.scene?.role !== 'scorer' && p.scene?.role !== 'hug') {
        const mine = p.side === scorer;
        if (p.vel.length() / rate < 1.0) { const pool = mine ? CELEBRATIONS : DEJECTED, n = pool[(p.i * 7 + hg + ag) % pool.length]; oneShot(p, p.A[n] ? n : mine ? 'Victory' : 'Disappointed', 2.6); }
        else if (st.scored?.p === p && st.playhead - st.scored.t < st.hz * 3) continue;          // the scorer's own (below)
        else if (mine) gesture(p, ANIM_CTX, ['G_ArmsUp', 'G_Cheer', 'G_Fist', 'G_Cheer'][(p.i + hg + ag) % 4], 0.15 + (p.i % 5) * 0.14);
        else if ((p.i + hg + ag) % 3) gesture(p, ANIM_CTX, (p.i + hg) % 2 ? 'G_HandsHead' : 'G_Rue', 0.35 + (p.i % 4) * 0.22);
      }
      if (!st.rp) st.cheer = 3.5;
      // the net bulges where the ball went in
      const n = stadium.nets.find(q => Math.sign(q.x) === Math.sign(toX(bx)));
      if (n) st.ripple = { net: n, z: clamp(toZ(by), -GOAL_W / 2, GOAL_W / 2), y: clamp(bz, 0.2, GOAL_H), t: 0 };
      if (!st.rp) opts.onGoal?.(scorer);
    }
    st.lastScore = [hg, ag];
    // V22: the final whistle: the winners' arms go up, the losers' heads go down, a draw gets applause (once)
    if (st.phase === 'finished' && !st.fullTime && !st.rp && !st.free && st.playhead >= latest - 1) {
      st.fullTime = true;
      for (const p of st.players) if (!p.gk && p.holder.visible && p.busy <= 0) {
        const d = (p.side ? ag - hg : hg - ag), pool = d > 0 ? CELEBRATIONS : d < 0 ? DEJECTED : ['Clapping', 'Breathing_Idle', 'Clapping'], n = pool[(p.i * 5 + hg) % pool.length];
        if (p.vel.length() < 1) { if (n !== 'Breathing_Idle' && oneShot(p, n, 3.2) && p.A[n]) p.A[n].time = (p.i % 4) * 0.12; }   // not in unison
        else gesture(p, ANIM_CTX, d > 0 ? 'G_ArmsUp' : d < 0 ? 'G_HandsHead' : 'G_Fist', (p.i % 5) * 0.15);
      }
    }
    st.cur = { bx, by, owner, players: st.players.map((p, i) => p.holder.visible ? [p.pos.x + W / 2, p.pos.z + H / 2, p.side, i] : null) };
    return { clock: a[1], second: secondHalf(a[0], a[1]), hg, ag, owner: owner >= 0 ? st.roster[owner] : null, playhead: st.playhead, bx, by, bz, ballSpeed };
  }

  // ---------------------------------------------------------------- cameras
  function updateCamera(dt, info, now) {
    const bp = ball.position;
    const desired = new THREE.Vector3(), look = new THREE.Vector3();
    if (!opts.demo && !info) {
      // waiting for the first picture of the match: hold the TV view of the centre circle (never fly over the stands)
      desired.set(0, TVC.y, TVC.z); look.set(0, 0, 0);
    } else if (opts.demo) {
      const a = now / 30000;
      desired.set(Math.sin(a) * 50, 13 + Math.sin(a * 1.7) * 2, Math.cos(a) * 33);
      look.set(-Math.sin(a) * 30, 7, -Math.cos(a) * 20);
    } else if (st.rp?.cam && (st.rp.cut || st.rp.stop?.on)) {
      // V22 offside graphic: high on the near side, standing on the offside line and looking straight along it
      desired.set(st.rp.cam.x, 24, -(H / 2 + 26)); look.set(st.rp.cam.x, 0, st.rp.cam.z);
      camera.fov = 26;
    } else if (st.rp) {
      // replay: high behind the goal that was scored in, a little to the side, following the ball
      const g = st.rp.gx;
      desired.set(g * (W / 2 + 6), 6.5, clamp(bp.z * 0.45, -8, 8) - 3);
      look.set(lerp(bp.x, g * W / 2, 0.15), 0.8, bp.z * 0.9);
      camera.fov = lerp(camera.fov, 46, dt * 2);
    } else if (st.cam === 'tv') {
      tvBroadcast(dt, info, desired, look);
    } else if (st.cam === 'alto') {
      desired.set(bp.x * 0.35, 92, -26 + bp.z * 0.15);
      look.set(bp.x * 0.35, 0, bp.z * 0.1);
      camera.fov = lerp(camera.fov, 40, dt * 2);
    } else if (st.cam === 'baliza') {
      // behind the goal the user's team attacks (changes at half-time)
      const dir = (opts.side === 1 ? -1 : 1) * (info.second ? -1 : 1);
      desired.set(-dir * (W / 2 + 18), 15, bp.z * 0.4);
      look.set(bp.x * 0.6 + dir * 8, 0, bp.z * 0.8);
      camera.fov = lerp(camera.fov, 42, dt * 2);
    } else { // perto: low and close to the ball
      desired.set(clamp(bp.x, -W / 2 - 2, W / 2 + 2) - 2, 9, Math.max(clamp(bp.z, -H / 2, H / 2) - 22, -H / 2 - 6));
      look.set(bp.x, 0.5, bp.z);
      camera.fov = lerp(camera.fov, 38, dt * 2);
    }
    // first real picture (or a camera change): jump straight there instead of gliding across the stadium
    const snap = !opts.demo && info && !st.camSnap;
    if (snap) st.camSnap = true;
    const k = opts.demo || snap || st.cam === 'tv' ? 1 : Math.min(1, dt * 3);   // the TV camera is already smoothed by its springs
    st.camPos.lerp(desired, k); st.camLook.lerp(look, snap || st.cam === 'tv' ? 1 : Math.min(1, dt * 4));
    camera.position.copy(st.camPos); camera.lookAt(st.camLook);
    // the stand on the camera's side would hide the players near the touchline: cut it away while the camera is behind it
    nearCut.constant = !opts.demo && camera.position.z < nearEdge ? -nearEdge : 1e6;
    // the ball is drawn bigger when the camera is far away, so it never disappears on screen
    ball.scale.setScalar(1.35); // always the same size (slightly larger than real so it reads on TV shots)
    if (st.slow < 0.9 && !opts.demo && st.cam !== 'tv' && !st.rp) camera.fov = lerp(camera.fov, Math.max(18, camera.fov - 6), dt * 2);
    camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- V16 broadcast camera (measured on a real TV-style feed)
  // One high camera on the near side, ~16° down, 45–75 m from the action, sliding along the touchline with the play and
  // turning towards the goal near the box; aim and zoom follow on critically damped springs (no overshoot).
  const BC = { aim: new THREE.Vector3(), aimV: new THREE.Vector3(), dist: 60, distV: 0, init: false };
  const DEP = 16 * Math.PI / 180, HFOV = 39 * Math.PI / 180;
  function spring(x, v, target, w, dt) { const f = 1 + 2 * dt * w, oo = w * w, hoo = dt * oo, hhoo = dt * hoo, det = 1 / (f + hhoo); return [(f * x + dt * v + hhoo * target) * det, (v + hoo * (target - x)) * det]; }
  function tvBroadcast(dt, info, desired, look) {
    const bp = ball.position;
    // V16 corner cut-scene: ~2.5 s before a corner is taken, a low shot by the corner flag, then back to the broadcast
    if (st.hasActs && st.playhead != null) {
      const rate = Math.max(1, st.hz * (st.slow || 1));
      const c = actsBetween(st.playhead, st.playhead + rate * 2.6).find(a => a[A_RS] === 'corner');
      if (c && !BC.cutDone?.has(actKey(c))) { BC.cut = { key: actKey(c), x: Math.sign(c[A_X0] / 10 - W / 2) * (W / 2), z: c[A_Y0] / 10 - H / 2 }; (BC.cutDone ||= new Set()).add(actKey(c)); }
      if (BC.cut && (actsBetween(st.playhead - rate * 0.2, st.playhead).some(a => actKey(a) === BC.cut.key))) BC.cut = null;   // the corner has been taken
    }
    if (BC.cut) {
      const sx = BC.cut.x, sz = Math.sign(BC.cut.z || 1) * (H / 2);
      // just outside the corner (inside the ad boards), low, looking across the box
      desired.set(sx + Math.sign(sx) * 2.6, 3.2, sz + Math.sign(sz) * 2.6);
      look.set(sx - Math.sign(sx) * 11, 1.0, sz - Math.sign(sz) * 14);
      camera.fov = 40; BC.init = false;   // the broadcast camera re-centres when the cut ends
      return;
    }
    // aim: the ball pulled a little towards the players around it (the action, not just the ball)
    let cx = 0, cz = 0, n = 0;
    for (const p of st.players) { if (!p.holder.visible || p.gk) continue; const dx = p.holder.position.x - bp.x, dz = p.holder.position.z - bp.z; if (dx * dx + dz * dz < 225) { cx += p.holder.position.x; cz += p.holder.position.z; n++; } }
    // the aim never goes right onto the near touchline: the near side of the stadium stays out of the picture
    const tx = n ? lerp(bp.x, cx / n, 0.3) : bp.x, tz = Math.max(-H / 2 + 13, n ? lerp(bp.z, cz / n, 0.3) : bp.z);
    const inFinal = Math.abs(tx) > W / 2 - 25, wide = Math.abs(tx) < 20;
    const setPiece = st.slow < 0.9;
    const wantD = setPiece && inFinal ? 42 : inFinal ? 46 : wide ? 72 : 60;
    if (!BC.init) { BC.aim.set(tx, 0, tz); BC.dist = wantD; BC.init = true; }
    // dead zone of ~2 m: tiny jitters of the ball do not move the camera
    const ex = tx - BC.aim.x, ez = tz - BC.aim.z, far = Math.hypot(ex, ez) > 2;
    const gx = far ? tx : BC.aim.x, gz = far ? tz : BC.aim.z;
    const w = 7, step = Math.min(dt, 0.05);
    [BC.aim.x, BC.aimV.x] = spring(BC.aim.x, BC.aimV.x, gx, w, step);
    [BC.aim.z, BC.aimV.z] = spring(BC.aim.z, BC.aimV.z, gz, w, step);
    [BC.dist, BC.distV] = spring(BC.dist, BC.distV, wantD, 2.5, step);
    const D = BC.dist, Dh = D * Math.cos(DEP), camX = 0.65 * BC.aim.x, dx = camX - BC.aim.x;
    const dz = Math.sqrt(Math.max(Dh * Dh - dx * dx, (0.45 * Dh) ** 2));
    desired.set(camX, D * Math.sin(DEP), BC.aim.z - dz);
    look.set(BC.aim.x, 0, BC.aim.z);
    // keep ~39° across the picture whatever the window shape
    camera.fov = 2 * Math.atan(Math.tan(HFOV / 2) / Math.max(0.5, camera.aspect)) * 180 / Math.PI;
  }

  // ---------------------------------------------------------------- goal net bulge
  function animateNet(dt) {
    const r = st.ripple; if (!r) return;
    r.t += dt;
    const mesh = r.net.back, pos = mesh.geometry.attributes.position, rest = mesh.userData.rest;
    const amp = r.t < 1.6 ? Math.sin(Math.min(r.t * 9, Math.PI / 2)) * Math.exp(-r.t * 2.2) * 0.55 : 0;
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
      const d = Math.hypot(z - r.z, y - r.y);
      const k = amp * Math.exp(-d * d / 1.2) * (1 + 0.25 * Math.sin(r.t * 18 - d * 6));
      pos.setXYZ(i, x + r.net.side * k, y, z);
    }
    pos.needsUpdate = true;
    if (r.t >= 1.6) st.ripple = null;
  }

  // ---------------------------------------------------------------- crowd animation (jumps after goals)
  function animateCrowd(dt, now) {
    const c = stadium.crowd; if (!c) return;
    st.cheer = Math.max(0, st.cheer - dt);
    // excitement: goals, and the ball close to a goal
    const nearGoal = !opts.demo && Math.abs(ball.position.x) > W / 2 - 20 ? 0.25 : 0;
    const want = Math.max(Math.min(1, st.cheer / 1.5), nearGoal, st.slow < 0.9 ? 0.4 : 0, opts.demo ? 0.08 : 0);
    c.uniforms.uCheer.value = lerp(c.uniforms.uCheer.value, want, Math.min(1, dt * 4));
    c.uniforms.uTime.value = now / 1000;
  }

  // ---------------------------------------------------------------- near stand cut-away
  // everything standing behind the front of the camera-side stand (its steps, fans, seats, poles, the houses behind)
  // is clipped from the picture; the ground stays, so the bottom of the screen is grass and track, not a hole
  const NS = STADIUMS[stadium.level].stands.find(q => q.side === 'N');
  // V16: the broadcast camera stands far behind the near side: everything beyond 2.2 m past the near touchline is cut
  // (stand, its overhanging roof, near boards and dugout), as on TV where the near side is never in the picture
  const nearEdge = -(H / 2 + 2.2);
  const nearCut = new THREE.Plane(new THREE.Vector3(0, 0, 1), opts.demo ? 1e6 : -nearEdge);  // the first camera already stands behind the near stand
  function applyNearCut() {
    const box = new THREE.Box3();
    scene.traverse(o => {
      if (!(o.isMesh || o.isSprite || o.isInstancedMesh) || o.isSkinnedMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some(m => !m || m.side === THREE.BackSide || /Ground|Grass|Pitch/.test(m.name || ''))) return;
      if (o.isInstancedMesh) { o.computeBoundingBox(); box.copy(o.boundingBox).applyMatrix4(o.matrixWorld); }
      else box.setFromObject(o);
      // flat things on the ground stay (the grass around the pitch), except the concrete and asphalt of the cut-away stand
      if (box.isEmpty() || box.min.z > nearEdge || (box.max.y - box.min.y < 0.3 && box.max.y < 0.6 && !mats.some(m => /Asphalt|Concrete|Gravel|Steps/.test(m.name || '')))) return;
      for (const m of mats) { if (m.clippingPlanes?.[0] === nearCut) continue; m.clippingPlanes = [nearCut]; m.needsUpdate = true; }
    });
  }
  // right away for the stands built in code, and again when the Blender stadium arrives (players may still be loading)
  applyNearCut(); stadium.model.then(() => applyNearCut());
  // ---------------------------------------------------------------- render loop
  let raf = 0, info = null;
  function resize() {
    const w = container.clientWidth || 800, h = container.clientHeight || Math.round(w * 9 / 16);
    if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    }
  }
  function loop(now) {
    if (!st.alive) return;
    raf = requestAnimationFrame(loop);
    if (!container.isConnected || document.hidden) { st.last = now; if (document.hidden) st.away = true; return; }
    if (st.away) { st.away = false; st.wakeT = now + 2500; }   // back from another tab: if the match went on, cut to it
    const real = Math.max(0, (now - st.last) / 1000), dt = Math.min(0.1, real); st.last = now;
    // V14.4: the match clock follows real time (up to half a second per picture), so a short freeze — loading the
    // players, a slow PC — no longer leaves the picture behind and then fast-forwards (everyone skating) or jumps
    st.playDt = Math.min(0.5, real);
    resize();
    if (st.ready) {
      if (opts.demo) stepDemo(dt, now);
      else { try { info = stepMatch(dt, now); } catch (e) { if (!st.err) { st.err = e; console.error('3D', e); } }   // V23: one bad frame never stops the picture
        if (info && (now | 0) % 4 === 0) stadium.drawBoard(st.short[0], st.short[1], info.hg, info.ag, clockText(info.clock, info.second)); }
    }
    updateShadows();
    animateCrowd(dt, now);
    animateNet(dt);
    updateCamera(dt, info, now);
    if (aoCam) { aoCam.copy(camera); aoCam.layers.set(0); }
    if (composer) composer.render(dt); else renderer.render(scene, camera);
    // labels (names, cards) are placed after the camera moved, so they sit exactly on the picture just drawn
    if (st.ready && !opts.demo && info) opts.onFrame?.(info);
    st.fpsAcc += dt; st.fpsN++; if (st.fpsAcc >= 1) { st.fps = Math.round(st.fpsN / st.fpsAcc); st.fpsAcc = 0; st.fpsN = 0; }
  }
  raf = requestAnimationFrame(loop);

  return {
    push, latestTick, ready: Promise.all([playersReady, stadium.model]).then(([r]) => { applyNearCut(); return r; }),
    get canvas() { return renderer.domElement; },
    setCamera(mode) { if (st.cam !== mode) st.camSnap = false; st.cam = mode; },
    get camera() { return st.cam; },
    get fps() { return st.fps; },
    /** Current positions in pitch metres (for the tactical radar). */
    snapshot() { return st.cur || null; },
    /** V16: the engine's ball actions received so far (see ACT_FIELDS in server/engine.js), in time order. */
    actions() { return st.acts; },
    roster() { return st.roster; },
    /** V16: actions whose moment is in [from, to] (frame ticks, fractional). */
    actionsBetween(from, to) { return actsBetween(from, to); },
    /** Engine roster (n, nm, s, yc, off…) in the same order as snapshot().players. */
    roster() { return st.roster || []; },
    officials() { return st.officials.map(o => [o.role, +o.pos.x.toFixed(1), +o.pos.z.toFixed(1), o.cur]); },
    get failed() { return !!st.failed; },
    seek(t) { endReplay(); st.playhead = t; st.paused = true; },
    /** V16: replay ticks [from, to] from behind the goal; resolves when it ends. ticksPerSec = engine ticks per match second. */
    replay(from, to, ticksPerSec = 10) { return startReplay(from, to, ticksPerSec); },
    /** V22: the offside moment again with the lines drawn (see startOffsideReplay); a promise, or null when not shown. */
    offsideReplay(mo) { return startOffsideReplay(mo); },
    skipReplay() { endReplay(); },
    get replaying() { return !!st.rp; },
    /** V22: true while the offside graphic is held on screen. */
    get replayFrozen() { return !!st.rp?.stop?.on; },
    /** V22: the call shown in the running replay: { m } = decimetres beyond the offside line (≤ 0: onside), or null. */
    get replayCall() { const d = st.rp?.stop?.data; return d ? { m: d.m } : null; },
    play(t) { endReplay(); st.playhead = t; st.paused = false; st.free = true; st.lastScore = null; st.lastOwner = -1; st.shownMoment.clear(); },
    /** Projects a world position (engine metres) to container pixels, for HTML labels. */
    project(x, y, z = 2.3) { const v = new THREE.Vector3(toX(x), z, toZ(y)).project(camera); const r = renderer.domElement.getBoundingClientRect(); return { x: (v.x + 1) / 2 * r.width, y: (1 - v.y) / 2 * r.height, visible: v.z < 1 }; },
    destroy() {
      st.alive = false; cancelAnimationFrame(raf);
      composer?.dispose?.(); gtao?.dispose?.();
      // free the GPU memory now (the pitch alone is a ~2800 px texture). Each match has its own renderer, so the
      // shared player model is simply uploaded again by the next one.
      const mats = new Set();
      scene.traverse(o => {
        if (o.geometry && !o.isSkinnedMesh) o.geometry.dispose();
        for (const m of [].concat(o.material || [])) mats.add(m);
      });
      for (const m of mats) {
        for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
        for (const u of Object.values(m.userData?.look || {})) if (u?.value?.isTexture) u.value.dispose();
        m.dispose();
      }
      if (scene.background?.isTexture) scene.background.dispose();
      renderer.dispose(); renderer.forceContextLoss?.(); renderer.domElement.remove();
    }
  };
}
