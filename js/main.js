import * as THREE from '../vendor/three.module.min.js';
import { VERT, FRAG } from './shaders.js';
import { derived, globalTone } from './surface.js';
import { BreastPhysics, MotionInput, Haptics } from './physics.js';
import { Input } from './input.js';
import { buildUI, showToast } from './ui.js';
import { makeMicroTexture } from './microtex.js';

const canvas = document.getElementById('stage');
const isMobile = navigator.maxTouchPoints > 1;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
} catch (e) {
  document.getElementById('nogl').style.display = 'grid';
  throw e;
}
renderer.setClearColor(0x0d0c0e, 1);
const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
let dpr = maxDpr;
renderer.setPixelRatio(dpr);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 1, 300);

const uniforms = {
  uShape:  { value: new THREE.Vector4() },
  uShape2: { value: new THREE.Vector4() },
  uAreola: { value: new THREE.Vector4() },
  uTone:   { value: 0.3 },
  uBreath: { value: 0 },
  uNipPos: { value: new THREE.Vector2() },
  uJig:    { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uJig2:   { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uPoke:   { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },
  uMicro:  { value: null },
};
uniforms.uMicro.value = makeMicroTexture(renderer);

const seg = isMobile ? [256, 200] : [320, 250];
const geo = new THREE.PlaneGeometry(64, 50, seg[0], seg[1]);
const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms });
mat.extensions = { derivatives: true };
const mesh = new THREE.Mesh(geo, mat);
mesh.frustumCulled = false;
scene.add(mesh);

// ---- physics ----
const physL = new BreastPhysics(0.97);
const physR = new BreastPhysics(1.035);
const motion = new MotionInput();
const haptics = new Haptics();
const shake = [0, 0];

// poke smoothing targets
const pokeT = [{ pos: [0, 0, 0], d: 0 }, { pos: [0, 0, 0], d: 0 }];

function applySettings(S) {
  const D = derived(S);
  uniforms.uShape.value.set(S.size, S.sag, S.sep, S.firm);
  uniforms.uShape2.value.set(S.width ?? 0.5, S.asym ?? 0.35, 0, 0);
  uniforms.uAreola.value.set(0.16 + 0.30 * S.aSize, S.aShade, S.aTex, S.nip);
  uniforms.uTone.value = globalTone(S);
  uniforms.uNipPos.value.set(S.nipX, S.nipY);
  physL.setParams(S, D.R);
  physR.setParams(S, D.R);
}

// Constant framing (reference bust at size=1) so the size slider visibly
// scales the breasts against a fixed torso. Fits WHICHEVER axis fills more:
// landscape fits the bust width edge-to-edge, portrait fits its height.
function frameCamera() {
  const top = 10.5, bottom = -16.0;
  const midY = (top + bottom) / 2;
  const fov = (camera.fov * Math.PI) / 180;
  const distH = ((top - bottom) * 1.04) / 2 / Math.tan(fov / 2);
  const halfW = 21.0;
  const distW = halfW / (Math.tan(fov / 2) * camera.aspect);
  const dist = Math.max(Math.min(distH, distW), 24) + 4.0;
  camera.position.set(0, midY + 2.5, dist);
  camera.lookAt(0, midY, 2.5);
}

// ---- UI ----
const ui = buildUI({
  onChange: applySettings,
  onZen: (on) => input.setZenMode(on),
  motion,
  toast: showToast,
});

const input = new Input({
  canvas,
  camera,
  getSettings: () => ui.settings,
  getJig: () => [physL.s1.x, physR.s1.x],
  phys: [physL, physR],
  motion,
  setPoke: (slot, pos, d) => {
    if (pos) pokeT[slot].pos = pos;
    pokeT[slot].d = d;
  },
  addShake: (ax, ay) => { shake[0] += ax; shake[1] += ay; },
  setZen: (on) => document.body.classList.toggle('zen', on),
  toast: showToast,
});

motion.start(); // no-op until granted on iOS; live immediately on Android

applySettings(ui.settings);
resize();
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));
function resize() {
  // phones in portrait: render landscape and CSS-rotate the whole stage,
  // so the scene is always widescreen (browsers cannot lock orientation
  // outside fullscreen)
  const rotated = isMobile && window.innerHeight > window.innerWidth;
  document.body.classList.toggle('rotated', rotated);
  input.rotated = rotated;
  motion.extraAngle = rotated ? 90 : 0;
  const w = rotated ? window.innerHeight : window.innerWidth;
  const h = rotated ? window.innerWidth : window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  frameCamera(ui.settings);
}

if (!localStorage.getItem('tj_seen')) {
  showToast('tilt · shake · poke', 4200);
  try { localStorage.setItem('tj_seen', '1'); } catch (_) {}
}

// ---- loop ----
let last = performance.now();
let ftAvg = 16;
const clock = { t: 0 };

function tick(now) {
  requestAnimationFrame(tick);
  let dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  ftAvg += (now && dt * 1000 - ftAvg) * 0.02;
  clock.t += dt;

  // breathing: ~4.6s cycle, sharper inhale
  const ph = (clock.t % 4.6) / 4.6;
  const br = Math.pow(0.5 - 0.5 * Math.cos(ph * Math.PI * 2), 1.35);
  uniforms.uBreath.value = br;

  // drive: device motion + pointer shake + a touch of breath sway
  const drive = motion.consumeDrive();
  drive[0] += shake[0];
  drive[1] += shake[1] + Math.sin(ph * Math.PI * 2) * 6;
  shake[0] = 0; shake[1] = 0;

  const sub = 2;
  for (let i = 0; i < sub; i++) {
    physL.step(dt / sub, drive);
    physR.step(dt / sub, drive);
  }
  haptics.update(dt, Math.max(physL.speed(), physR.speed()));

  uniforms.uJig.value[0].fromArray(physL.s1.x);
  uniforms.uJig.value[1].fromArray(physR.s1.x);
  uniforms.uJig2.value[0].fromArray(physL.ripple());
  uniforms.uJig2.value[1].fromArray(physR.ripple());

  for (let s = 0; s < 2; s++) {
    const u = uniforms.uPoke.value[s];
    const t = pokeT[s];
    u.x += (t.pos[0] - u.x) * 0.5;
    u.y += (t.pos[1] - u.y) * 0.5;
    u.z += (t.pos[2] - u.z) * 0.5;
    u.w += (t.d - u.w) * (t.d > u.w ? 0.25 : 0.18);
  }

  // adaptive resolution: degrade only under real strain, recover when easy
  if (ftAvg > 30 && dpr > 1.5) {
    dpr -= 0.25;
    renderer.setPixelRatio(dpr);
    ftAvg = 16;
  } else if (ftAvg < 11 && dpr < maxDpr) {
    dpr = Math.min(maxDpr, dpr + 0.25);
    renderer.setPixelRatio(dpr);
    ftAvg = 16;
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(tick);

// ---- debug hooks (used by headless tests; harmless in prod) ----
window.__tj = {
  set: (k, v) => ui.set(k, v),
  get: () => ({ ...ui.settings }),
  impulse: (x, y, z = 0) => {
    physL.s1.v[0] += x; physL.s1.v[1] += y; physL.s1.v[2] += z;
    physR.s1.v[0] += x * 1.06; physR.s1.v[1] += y * 0.94; physR.s1.v[2] += z;
  },
  state: () => ({ jigL: [...physL.s1.x], jigR: [...physR.s1.x], dpr, ftAvg }),
  zen: (on) => input.setZenMode(on),
};
