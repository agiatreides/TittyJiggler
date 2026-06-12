import * as THREE from '../vendor/three.module.min.js';

// Tileable skin micro-detail texture, generated at startup (no assets).
// rg = micro-normal xy (0.5 centered), b = roughness jitter (0.5 centered).
// Mipmapped + anisotropic so it prefilters instead of aliasing into shimmer
// the way per-fragment analytic noise does. Chest skin: shallow cross-hatched
// striations + sparse pores.

function h2(x, y, seed) {
  let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

export function makeMicroTexture(renderer) {
  const S = 256;
  const P = 14; // voronoi cells per side -> pore spacing ~18px (~1.3mm at 2.6cm tile)
  const pts = [];
  for (let cy = 0; cy < P; cy++) {
    pts.push([]);
    for (let cx = 0; cx < P; cx++) {
      pts[cy].push([cx + h2(cx, cy, 1), cy + h2(cx, cy, 2)]);
    }
  }

  const height = new Float32Array(S * S);
  const TWO_PI = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * P;
      const v = (y / S) * P;
      const ci = Math.floor(u), cj = Math.floor(v);
      let f1 = 9;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const wx = (ci + dx + P) % P, wy = (cj + dy + P) % P;
          const pt = pts[wy][wx];
          let px = pt[0] + (ci + dx - wx); // unwrap across tile border
          let py = pt[1] + (cj + dy - wy);
          const d = Math.hypot(u - px, v - py);
          if (d < f1) f1 = d;
        }
      }
      // pores: small dimples at voronoi centers
      const pore = Math.max(0, 1 - f1 / 0.22);
      // two rotated striation sets (integer cycle counts keep it tileable)
      const a1 = (x * 11 + y * 5) / S * TWO_PI;
      const a2 = (x * -4 + y * 13) / S * TWO_PI;
      const wob = h2(x & 31, y & 31, 5) * 0.8;
      const r1 = Math.sin(a1 + wob);
      const r2 = Math.sin(a2 + wob * 1.7);
      // fine grain
      const g = h2(x, y, 9) - 0.5;
      height[y * S + x] = -pore * pore * 0.9 + r1 * 0.16 + r2 * 0.13 + g * 0.10;
    }
  }

  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const hx = height[y * S + ((x + 1) % S)] - height[y * S + ((x - 1 + S) % S)];
      const hy = height[((y + 1) % S) * S + x] - height[((y - 1 + S) % S) * S + x];
      data[i * 4] = Math.max(0, Math.min(255, 128 - hx * 220));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 - hy * 220));
      const rj = 0.5 + height[i] * 0.55 + (h2(x, y, 13) - 0.5) * 0.25;
      data[i * 4 + 2] = Math.max(0, Math.min(255, rj * 255));
      data[i * 4 + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}
