// GLSL for the procedural bust. The surface is a closed-form function of the
// plane param (cm) + shape uniforms + physics state, evaluated in the vertex
// shader; normals come from forward differences of the same function.
// KEEP IN SYNC with the JS mirror in surface.js (picking raycast).

const NOISE = /* glsl */ `
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += amp * vnoise(p);
    p *= 2.13;
    amp *= 0.5;
  }
  return v;
}
`;

export const VERT = /* glsl */ `
precision highp float;

uniform vec4 uShape;    // x size, y sag, z sep, w firm
uniform vec4 uShape2;   // x width (slender..wide), y asymmetry, zw unused
uniform vec4 uAreola;   // x areola radius ratio of R, y shade, z texture, w nipple
uniform vec2 uNipPos;   // nipple offset, x lateral / y vertical, -1..1
uniform vec3 uJig[2];   // primary jiggle offset per breast (cm)  [0]=left(-x)
uniform vec3 uJig2[2];  // secondary ripple offset
uniform vec4 uPoke[2];  // xyz world point, w dent depth (cm)
uniform float uBreath;  // 0..1

varying vec3 vPos;
varying vec2 vRest;
varying vec3 vNrm;
varying vec4 vW;   // wL, wR, lowerL, lowerR
varying vec4 vA;   // rnL, rnR, creaseL, creaseR
varying vec4 vAq;  // areola-local coords: L.xy, R.xy

${NOISE}

float bR()    { return 8.0 * pow(uShape.x, 0.9); }
float bDepth(){ return 6.4 * pow(uShape.x, 1.25) * mix(0.92, 1.06, uShape.w) * (1.0 - 0.26 * uShape.y); }
float bSep()  { return bR() * mix(1.02, 1.42, uShape.z); }
float bSag()  { return bR() * mix(0.06, 1.00, uShape.y); }

float cylZ(float x, float r) {
  float c = min(abs(x), r * 0.985);
  return r - sqrt(r * r - c * c);
}

float smax(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(b, a, h) + k * h * (1.0 - h);
}

float gauss2(vec2 d, vec2 s) {
  vec2 t = d / s;
  return exp(-0.5 * dot(t, t));
}

void breast(vec2 p, float s, out float d, out float w, out float rn, out float lower, out vec2 aq, out float crease) {
  // organic asymmetry, magnitude on a slider: the pair is never a mirror image
  float am = uShape2.y * 2.0;
  float R = bR() * (1.0 + (s < 0.0 ? 0.030 : -0.015) * am);
  float depth = bDepth() * (1.0 + (s < 0.0 ? 0.015 : -0.010) * am);
  float sagS = bSag() * (1.0 + (s < 0.0 ? 0.05 : -0.03) * am);
  float sag = uShape.y;
  vec2 c = vec2(s * bSep(), -1.5 + (s < 0.0 ? 0.18 : -0.12) * am);
  vec2 q = p - c;
  q.x *= s; // +x = lateral (outward) on both sides
  float r0 = length(q) / R;
  float cw = pow(max(1.0 - r0 * r0 * 0.55, 0.0), 2.0);
  vec2 qs = vec2(q.x, q.y + sagS * cw); // sample up => mass settles down
  qs.x -= 0.30 * uNipPos.x * R * cw;    // east-west: mass splays with nipple direction
  lower = clamp(-qs.y / R, 0.0, 1.0);
  float upper = clamp(qs.y / R, 0.0, 1.0);
  float Rl = R * (1.0
    + 0.30 * mix(0.45, 1.0, sag) * lower
    + 0.20 * clamp(q.x / R, 0.0, 1.2)
    - 0.10 * upper * sag);
  float W = mix(0.78, 1.18, uShape2.x);  // slender/narrow <-> wide/athletic footprint
  depth *= pow(1.0 / W, 0.6);            // width-projection tradeoff at ~constant volume
  float r = length(vec2(qs.x * 0.92 / W, qs.y)) / Rl;
  float k = 1.35 + upper * (0.55 + 1.1 * sag) - lower * 0.45 * sag;
  d = depth * pow(max(1.0 - r * r, 0.0), k);
  float scoop = sag * depth * 0.14 * gauss2(qs - vec2(0.0, R * 0.72), vec2(R * 0.85, R * 0.60));
  d = max(d - scoop * smoothstep(0.0, 0.18 * depth, d), 0.0);
  // pencil-test fold: tissue rests against the chest, a soft tucked crease
  crease = exp(-pow((r - 1.02) / 0.12, 2.0)) * lower * sag;
  d -= 0.50 * crease;
  // areola mound + nipple
  vec2 npc = vec2((0.02 + 0.22 * uNipPos.x) * R, -(0.05 + 0.18 * sag) * R + 0.22 * uNipPos.y * R);
  aq = qs - npc;
  rn = length(aq);
  float aR = uAreola.x * R;
  float onB = smoothstep(0.04 * depth, 0.30 * depth, d);
  float puff = 0.18 + 0.08 * uAreola.w;
  d += puff * smoothstep(aR * 1.45, aR * 0.15, rn) * onB;
  float nR = aR * mix(0.30, 0.42, uAreola.w);
  float nipH = mix(0.22, 1.05, uAreola.w);
  d += nipH * smoothstep(nR, nR * 0.4, rn) * onB;
  w = clamp(d / depth, 0.0, 1.0);
}

vec3 surf(vec2 p, out vec4 oW, out vec4 oA, out vec4 oAq) {
  float z = -cylZ(p.x, 26.0) - 0.75 * cylZ(p.y - 4.0, 40.0);
  // clavicles + suprasternal notch
  vec2 d1 = vec2(abs(p.x) - 7.0, p.y - (15.0 + abs(p.x) * 0.10));
  z += 0.55 * gauss2(d1, vec2(6.5, 1.6));
  z -= 0.50 * gauss2(p - vec2(0.0, 16.5), vec2(1.7, 1.5));
  // breathing: upper chest rises
  z += 0.40 * uBreath * smoothstep(-12.0, 10.0, p.y);
  // broad, very-low-frequency asymmetry only — silhouettes stay clean
  z += (fbm(p * 0.10) - 0.5) * 0.30;

  float dL; float wL; float rnL; float lowL; vec2 aqL; float crL;
  float dR; float wR; float rnR; float lowR; vec2 aqR; float crR;
  breast(p, -1.0, dL, wL, rnL, lowL, aqL, crL);
  breast(p,  1.0, dR, wR, rnR, lowR, aqR, crR);
  float D = smax(dL, dR, 0.9);
  D *= 1.0 + 0.012 * uBreath;
  z += D;

  vec3 pos = vec3(p, z);
  float wl2 = wL * wL;
  float wr2 = wR * wR;
  pos += uJig[0] * (0.45 * wL + 0.55 * wl2) + uJig2[0] * (wl2 * wL);
  pos += uJig[1] * (0.45 * wR + 0.55 * wr2) + uJig2[1] * (wr2 * wR);
  for (int i = 0; i < 2; i++) {
    float pd = uPoke[i].w;
    if (pd > 0.0001) {
      vec3 dv = pos - uPoke[i].xyz;
      float fall = exp(-dot(dv, dv) / (2.0 * 2.3 * 2.3));
      pos.z -= pd * fall * max(wL, wR);
    }
  }
  oW = vec4(wL, wR, lowL, lowR);
  oA = vec4(rnL, rnR, crL, crR);
  oAq = vec4(aqL, aqR);
  return pos;
}

void main() {
  vec2 p = position.xy;
  vec4 w; vec4 a; vec4 aq;
  vec3 P = surf(p, w, a, aq);
  float e = 0.35;
  vec4 t0; vec4 t1; vec4 t2;
  vec3 Pu = surf(p + vec2(e, 0.0), t0, t1, t2);
  vec3 Pv = surf(p + vec2(0.0, e), t0, t1, t2);
  vec3 N = normalize(cross(Pu - P, Pv - P));
  vPos = P;
  vRest = p;
  vNrm = N;
  vW = w;
  vA = a;
  vAq = aq;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(P, 1.0);
}
`;

export const FRAG = /* glsl */ `
precision highp float;

uniform float uTone;
uniform vec4 uAreola;
uniform vec4 uShape;
uniform sampler2D uMicro;

varying vec3 vPos;
varying vec2 vRest;
varying vec3 vNrm;
varying vec4 vW;
varying vec4 vA;   // zw carry the under-fold crease masks
varying vec4 vAq;

${NOISE}

float voro(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float md = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(hash(i + g), hash(i + g + 19.19));
      md = min(md, length(g + o - f));
    }
  }
  return md;
}

vec3 skinRamp(float t) {
  // pale -> light -> light tan -> tan -> brown -> deep brown -> very deep
  vec3 a0 = pow(vec3(0.969, 0.890, 0.847), vec3(2.2));
  vec3 a1 = pow(vec3(0.941, 0.812, 0.714), vec3(2.2));
  vec3 a2 = pow(vec3(0.875, 0.690, 0.557), vec3(2.2));
  vec3 a3 = pow(vec3(0.753, 0.541, 0.373), vec3(2.2));
  vec3 a4 = pow(vec3(0.588, 0.376, 0.235), vec3(2.2));
  vec3 a5 = pow(vec3(0.420, 0.251, 0.153), vec3(2.2));
  vec3 a6 = pow(vec3(0.275, 0.180, 0.130), vec3(2.2));
  vec3 a7 = pow(vec3(0.196, 0.130, 0.098), vec3(2.2));
  float x = clamp(t, 0.0, 1.0) * 7.0;
  vec3 c = mix(a0, a1, clamp(x, 0.0, 1.0));
  c = mix(c, a2, clamp(x - 1.0, 0.0, 1.0));
  c = mix(c, a3, clamp(x - 2.0, 0.0, 1.0));
  c = mix(c, a4, clamp(x - 3.0, 0.0, 1.0));
  c = mix(c, a5, clamp(x - 4.0, 0.0, 1.0));
  c = mix(c, a6, clamp(x - 5.0, 0.0, 1.0));
  c = mix(c, a7, clamp(x - 6.0, 0.0, 1.0));
  return c;
}

float ggx(float ndh, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * dd * dd);
}

float wrapDiff(vec3 N, vec3 L, float wrap) {
  float ndl = dot(N, L);
  float d = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
  return d * d * (3.0 - 2.0 * d);
}

vec3 aces(vec3 x) {
  return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// Penner pre-integrated skin diffuse, analytic LUT fit (Simon Yeung / GPU Pro 2)
vec3 preIntSkin(float ndl, float curv01) {
  float NdL = ndl * 0.5 + 0.5;
  float curva = (1.0 / (curv01 * 0.4375 + 0.0625) - 2.0) / 14.0;
  float omc = 1.0 - curva;
  vec3 rangeMin = vec3(0.0, 0.3, 0.3);
  vec3 rangeMax = vec3(1.0, 0.7, 0.7);
  vec3 offs = vec3(0.0, 0.06, 0.06);
  vec3 t = clamp(NdL * (1.0 / (rangeMax - rangeMin)) + (offs + rangeMin) / (rangeMin - rangeMax), 0.0, 1.0);
  vec3 lowerLine = (t * t) * vec3(0.65, 0.5, 0.9);
  lowerLine.r += 0.045;
  lowerLine.b *= t.b;
  vec3 m0 = vec3(1.75, 2.0, 1.97);
  vec3 upperLine = clamp(NdL * m0 + vec3(0.99) - m0, 0.0, 1.0);
  vec3 lerpMin = vec3(0.0, 0.35, 0.35);
  vec3 lerpMax = vec3(1.0, 0.7, 0.6);
  vec3 lt = clamp(NdL * (1.0 / (lerpMax - lerpMin)) + lerpMin / (lerpMin - lerpMax), 0.0, 1.0);
  vec3 curve0 = mix(lowerLine, upperLine, lt * lt);
  vec3 m1 = vec3(1.95, 2.0, 2.0);
  vec3 curve1 = clamp(NdL * m1 + vec3(0.99, 0.99, 1.0) - m1, 0.0, 1.0);
  float omc2 = omc * omc;
  return mix(curve0, curve1, 1.0 - omc2 * omc2);
}

// 9-coeff SH irradiance, warm soft-studio probe (Ramamoorthi-Hanrahan eval)
vec3 shIrradiance(vec3 n) {
  float c1 = 0.429043;
  float c2 = 0.511664;
  float c3 = 0.743125;
  float c4 = 0.886227;
  float c5 = 0.247708;
  vec3 L00  = vec3(0.40, 0.40, 0.41);
  vec3 L1m1 = vec3(0.09, 0.09, 0.11);
  vec3 L10  = vec3(0.06, 0.05, 0.04);
  vec3 L11  = vec3(0.12, 0.10, 0.08);
  vec3 L2m2 = vec3(0.02, 0.02, 0.01);
  vec3 L2m1 = vec3(0.01, 0.00, -0.01);
  vec3 L20  = vec3(-0.04, -0.05, -0.06);
  vec3 L21  = vec3(0.04, 0.03, 0.02);
  vec3 L22  = vec3(0.03, 0.01, -0.01);
  return c1 * L22 * (n.x * n.x - n.y * n.y) + c3 * L20 * n.z * n.z + c4 * L00 - c5 * L20
       + 2.0 * c1 * (L2m2 * n.x * n.y + L21 * n.x * n.z + L2m1 * n.y * n.z)
       + 2.0 * c2 * (L11 * n.x + L1m1 * n.y + L10 * n.z);
}

void main() {
  float sL = step(vW.y, vW.x); // 1 when left breast dominates this fragment
  float w = max(vW.x, vW.y);
  float lower = mix(vW.w, vW.z, sL);
  float rn = mix(vA.y, vA.x, sL);
  vec2 aq = mix(vAq.zw, vAq.xy, sL);
  float R = 8.0 * pow(uShape.x, 0.9);
  float aR = uAreola.x * R;
  float nR = aR * mix(0.30, 0.42, uAreola.w);

  // ---- normal + procedural micro detail ----
  vec3 N = normalize(vNrm);
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
  vec3 B = cross(N, T);

  // areola mask with organic rim wobble
  float wob = (fbm(aq * (14.0 / max(aR, 0.001)) + 11.3) - 0.5) * aR * 0.09;
  float aMask = (1.0 - smoothstep(aR * 0.86, aR * 1.06, rn + wob)) * step(0.02, w);
  float nipM = 1.0 - smoothstep(nR * 0.5, nR * 1.05, rn);

  // Montgomery glands + crinkle inside areola
  vec2 mGrad = vec2(0.0);
  float mg = 0.0;
  if (aMask > 0.01) {
    vec2 mq = aq * (3.1 / max(aR, 0.001)) + 7.3;
    float v0 = voro(mq);
    mg = smoothstep(0.40, 0.12, v0) * aMask * smoothstep(nR * 1.05, nR * 1.6, rn) * uAreola.z;
    float ve = 0.22;
    mGrad = vec2(voro(mq + vec2(ve, 0.0)) - v0, voro(mq + vec2(0.0, ve)) - v0) * -2.4 * mg;
    vec2 cq = aq * (7.5 / max(aR, 0.001));
    float c0 = vnoise(cq);
    mGrad += vec2(vnoise(cq + vec2(0.4, 0.0)) - c0, vnoise(cq + vec2(0.0, 0.4)) - c0)
           * 0.30 * aMask * uAreola.z;
  }

  vec2 g = mGrad * 0.5;
  N = normalize(N + T * g.x + B * g.y);

  // ---- albedo: hue-zoned living skin ----
  vec3 alb = skinRamp(uTone);
  float mot = fbm(vRest * 0.9);
  alb *= 0.975 + 0.05 * (mot - 0.5);
  // hue zones: faint warm/cool drift across the chest
  float zoneR = fbm(vRest * 0.12 + 4.2);
  alb *= mix(vec3(1.0), vec3(1.02, 0.985, 0.965), smoothstep(0.4, 0.7, zoneR) * 0.7);
  alb *= mix(vec3(1.0), vec3(0.985, 0.995, 1.02),
             smoothstep(2.0, 14.0, vRest.y) * smoothstep(4.0, 16.0, abs(vRest.x)) * 0.6);

  float cleav = clamp(vW.x * vW.y * 6.0, 0.0, 1.0);
  float creaseV = mix(vA.w, vA.z, sL);
  float fold = clamp(lower * smoothstep(0.40, 0.06, w) * step(0.003, w) + creaseV * 1.0, 0.0, 1.0);
  float flush = clamp(cleav * 0.6 + fold * 0.8, 0.0, 1.0);
  alb = mix(alb, alb * vec3(1.10, 0.80, 0.76), flush * 0.22 * (1.0 - uTone * 0.4));

  float vein = smoothstep(0.45, 0.75, fbm(vRest * vec2(0.55, 0.22) + 3.7))
             * smoothstep(-2.0, 12.0, vRest.y) * (1.0 - w);
  alb = mix(alb, alb * vec3(0.88, 0.95, 1.02), vein * 0.18 * (1.0 - uTone * 0.7));

  vec3 areCol = alb * mix(vec3(0.88, 0.60, 0.52), vec3(0.38, 0.21, 0.18), uAreola.y);
  alb = mix(alb, areCol, aMask * 0.94);
  alb *= 1.0 + mg * 0.05;
  alb = mix(alb, areCol * vec3(0.80, 0.66, 0.66), nipM * 0.6);

  // ---- occlusion (blood-tinted, not black) ----
  float ao = clamp(1.0 - 0.50 * cleav - 0.45 * fold, 0.0, 1.0);
  vec3 aoTint = mix(vec3(0.45, 0.28, 0.24), vec3(1.0), ao);

  float rough = 0.40
    - 0.08 * nipM
    - 0.05 * uTone
    - 0.16 * mg
    + 0.06 * aMask * uAreola.z;
  rough = clamp(rough, 0.18, 0.85);

  // ---- lighting: pre-integrated skin + dual-lobe spec + SH ambient ----
  vec3 V = normalize(cameraPosition - vPos);

  // micro detail perturbs the SPECULAR normal only; diffuse stays smooth
  vec3 micro = texture2D(uMicro, vRest / 2.6).rgb;
  vec3 Ns = normalize(N + T * (micro.r - 0.5) * 0.22 + B * (micro.g - 0.5) * 0.22);
  float rough2 = clamp(rough + (micro.b - 0.5) * 0.16, 0.15, 0.9);

  // specular AA: widen roughness by geometric normal variance (Filament)
  vec3 duN = dFdx(N);
  vec3 dvN = dFdy(N);
  float kernelR = min(0.3 * (dot(duN, duN) + dot(dvN, dvN)), 0.2);
  float alphaR = rough2 * rough2;
  float roughEff = pow(clamp(alphaR * alphaR + kernelR, 0.0001, 1.0), 0.25);

  // curvature drives scattering; a soft mass scatters even where it is flat
  float invR = length(fwidth(N)) / max(length(fwidth(vPos)), 1e-6);
  float lutIn = clamp(max(invR * 2.4, 0.30 + 0.45 * w * (1.0 - uShape.w * 0.4)), 0.0, 1.0);
  lutIn *= 1.0 - uTone * 0.35;

  vec3 K = normalize(vec3(0.55, 0.50, 0.66));
  vec3 K1 = normalize(K + vec3(0.22, 0.10, 0.0));
  vec3 K2 = normalize(K + vec3(-0.12, 0.24, 0.10));
  vec3 K3 = normalize(K + vec3(-0.10, -0.22, 0.06));
  float ndlAvg = (dot(N, K1) + dot(N, K2) + dot(N, K3)) / 3.0;
  vec3 keyC = vec3(1.06, 0.96, 0.88) * 1.45;
  vec3 brdfD = preIntSkin(ndlAvg, lutIn);

  vec3 H = normalize(K + V);
  float ndh = max(dot(Ns, H), 0.0);
  float hdv = max(dot(H, V), 0.0);
  float fr = 0.028 + 0.972 * pow(1.0 - hdv, 5.0);
  float spec = (ggx(ndh, roughEff * 0.75) * 0.85 + ggx(ndh, roughEff * 1.30) * 0.15) * fr
             * smoothstep(-0.05, 0.18, dot(N, K));

  vec3 col = keyC * (alb * brdfD + vec3(spec));

  vec3 F = normalize(vec3(-0.65, 0.05, 0.55));
  col += vec3(0.36, 0.44, 0.60) * 0.40 * alb * wrapDiff(N, F, 0.36);
  vec3 Rm = normalize(vec3(0.10, 0.92, -0.38));
  col += vec3(0.90, 0.85, 0.80) * 0.30 * alb * wrapDiff(N, Rm, 0.20);

  // soft studio ambient
  col += alb * shIrradiance(N) * 0.32;

  // asperity rim (peach fuzz) keeps the silhouette alive
  float ndv = max(dot(N, V), 0.0);
  col += pow(1.0 - ndv, 4.0) * vec3(0.55, 0.34, 0.26) * 0.12 * clamp(ndlAvg * 0.5 + 0.5, 0.0, 1.0);

  col *= aoTint;

  vec3 lum = vec3(dot(col, vec3(0.299, 0.587, 0.114)));
  col = mix(lum, col, 1.10);

  // studio spot: bust lit, edges melt into shadow
  vec2 sc = (vRest - vec2(0.0, -3.0)) * vec2(0.95, 1.22);
  float spotR = 10.0 + 4.5 * uShape.x;
  float spot = 1.0 - smoothstep(spotR, spotR + 15.0, length(sc));
  col *= mix(0.14, 1.0, spot);
  float ef = smoothstep(29.0, 23.5, abs(vRest.x)) * smoothstep(25.0, 21.0, abs(vRest.y));
  col *= ef;

  // exposure + gentle black lift, then film response
  col = col * 0.66 + 0.006;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(gl_FragCoord.xy) - 0.5) * (2.0 / 255.0);
  gl_FragColor = vec4(col, 1.0);
}
`;
