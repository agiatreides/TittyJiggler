// JS mirror of the rest-pose surface in shaders.js (vertex shader surf()).
// Used only for touch picking — areola micro-detail and scoop are omitted,
// physics offsets are approximated as a z-shift. Keep formulas in sync.

export const DEFAULTS = {
  size: 1.0,
  sag: 0.45,
  width: 0.5,
  asym: 0.35,
  nipX: 0,
  nipY: 0,
  sep: 0.5,
  firm: 0.45,
  race: 0,
  tone: 0.50,
  aSize: 0.38,
  aShade: 0.50,
  aTex: 0.45,
  nip: 0.50,
};

// race preset -> sub-range of the global melanin ramp; tone slider moves within it
export function globalTone(S) {
  const lo = [0.02, 0.30, 0.58][S.race] ?? 0.02;
  const span = [0.30, 0.30, 0.40][S.race] ?? 0.30;
  return lo + span * S.tone;
}

export function derived(S) {
  const R = 8.0 * Math.pow(S.size, 0.9);
  return {
    R,
    depth: 6.4 * Math.pow(S.size, 1.25) * (0.92 + 0.14 * S.firm) * (1 - 0.26 * S.sag),
    sep: R * (1.02 + 0.40 * S.sep),
    sagS: R * (0.06 + 0.94 * S.sag),
    cy: -1.5,
  };
}

function cylZ(x, r) {
  const c = Math.min(Math.abs(x), r * 0.985);
  return r - Math.sqrt(r * r - c * c);
}

function smax(a, b, k) {
  const h = Math.min(Math.max(0.5 + 0.5 * (a - b) / k, 0), 1);
  return b + (a - b) * h + k * h * (1 - h);
}

function breastField(px, py, s, S, D) {
  // mirror the shader's per-side asymmetry + width/splay
  const am = (S.asym ?? 0.35) * 2.0;
  const R = D.R * (1 + (s < 0 ? 0.030 : -0.015) * am);
  let depth = D.depth * (1 + (s < 0 ? 0.015 : -0.010) * am);
  const sagS = D.sagS * (1 + (s < 0 ? 0.05 : -0.03) * am);
  const { sep } = D;
  const cy = D.cy + (s < 0 ? 0.18 : -0.12) * am;
  let qx = (px - s * sep) * s;
  let qy = py - cy;
  const r0 = Math.hypot(qx, qy) / R;
  const cw = Math.pow(Math.max(1 - r0 * r0 * 0.55, 0), 2);
  const qsx = qx - 0.30 * (S.nipX ?? 0) * R * cw;
  const qsy = qy + sagS * cw;
  const lower = Math.min(Math.max(-qsy / R, 0), 1);
  const upper = Math.min(Math.max(qsy / R, 0), 1);
  const Rl = R * (1
    + 0.30 * (0.45 + 0.55 * S.sag) * lower
    + 0.20 * Math.min(Math.max(qx / R, 0), 1.2)
    - 0.10 * upper * S.sag);
  const W = 0.78 + 0.40 * (S.width ?? 0.5);
  depth *= Math.pow(1 / W, 0.6);
  const r = Math.hypot((qsx * 0.92) / W, qsy) / Rl;
  const k = 1.35 + upper * (0.55 + 1.1 * S.sag) - lower * 0.45 * S.sag;
  const d = depth * Math.pow(Math.max(1 - r * r, 0), k);
  return { d, w: Math.min(Math.max(d / depth, 0), 1) };
}

// Rest surface height + per-breast weights at plane point (x, y), with the
// current jiggle offsets folded in as an approximate z displacement.
export function surfaceAt(x, y, S, jig) {
  const D = derived(S);
  let z = -cylZ(x, 26.0) - 0.75 * cylZ(y - 4.0, 40.0);
  const L = breastField(x, y, -1, S, D);
  const Rb = breastField(x, y, 1, S, D);
  z += smax(L.d, Rb.d, 0.9);
  if (jig) {
    const wl2 = L.w * L.w;
    const wr2 = Rb.w * Rb.w;
    z += jig[0][2] * (0.45 * L.w + 0.55 * wl2) + jig[1][2] * (0.45 * Rb.w + 0.55 * wr2);
  }
  return { z, wL: L.w, wR: Rb.w };
}
