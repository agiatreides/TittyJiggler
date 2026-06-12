import * as THREE from '../vendor/three.module.min.js';
import { surfaceAt, derived } from './surface.js';

// Pointer interaction: grab/poke/fling on flesh, shake-drag on background,
// long-press to leave zen mode, first-gesture motion permission (iOS).

export class Input {
  constructor(opts) {
    Object.assign(this, opts);
    // opts: canvas, camera, getSettings, getJig, phys [L,R], motion,
    //       setPoke(slot, pos, depth), addShake(ax, ay), setZen(on), toast(msg)
    this.pointers = new Map();
    this.zen = false;
    this.longTimer = null;

    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.zen) this.setZenMode(false);
    });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && this.zen) this.setZenMode(false, true);
    });
  }

  setZenMode(on, skipFs) {
    this.zen = on;
    this.setZen(on);
    if (on) {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        el.requestFullscreen().then(() => {
          if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        }).catch(() => {});
        this.toast('long-press to exit');
      } else {
        // iPhone Safari has no fullscreen API
        this.toast('long-press to exit · Add to Home Screen for true fullscreen', 4200);
      }
    } else if (!skipFs && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  ndc(e) {
    if (this.rotated) {
      const W = window.innerWidth, H = window.innerHeight;
      const cx = e.clientY;
      const cy = W - e.clientX;
      return [(cx / H) * 2 - 1, -((cy / W) * 2 - 1)];
    }
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)];
  }

  rayAt(nx, ny) {
    const origin = this.camera.position.clone();
    const p = new THREE.Vector3(nx, ny, 0.5).unproject(this.camera);
    return { origin, dir: p.sub(origin).normalize() };
  }

  worldAtZ(nx, ny, z) {
    const { origin, dir } = this.rayAt(nx, ny);
    const t = (z - origin.z) / dir.z;
    return [origin.x + dir.x * t, origin.y + dir.y * t, z];
  }

  pick(nx, ny) {
    const S = this.getSettings();
    const jig = this.getJig();
    const { origin, dir } = this.rayAt(nx, ny);
    const tA = (14 - origin.z) / dir.z;
    const tB = (-5 - origin.z) / dir.z;
    let lo = tA, hi = tB, prev = null;
    const N = 32;
    for (let i = 0; i <= N; i++) {
      const t = tA + (tB - tA) * (i / N);
      const x = origin.x + dir.x * t;
      const y = origin.y + dir.y * t;
      const z = origin.z + dir.z * t;
      const s = surfaceAt(x, y, S, jig);
      const above = z > s.z;
      if (prev !== null && prev && !above) { hi = t; break; }
      if (above) { lo = t; prev = true; } else if (prev === null) { return null; }
      if (i === N) return null;
    }
    for (let i = 0; i < 8; i++) {
      const t = (lo + hi) / 2;
      const x = origin.x + dir.x * t;
      const y = origin.y + dir.y * t;
      const z = origin.z + dir.z * t;
      const s = surfaceAt(x, y, S, jig);
      if (z > s.z) lo = t; else hi = t;
    }
    const t = (lo + hi) / 2;
    const x = origin.x + dir.x * t;
    const y = origin.y + dir.y * t;
    const z = origin.z + dir.z * t;
    const s = surfaceAt(x, y, S, jig);
    return { x, y, z, wL: s.wL, wR: s.wR };
  }

  down(e) {
    this.canvas.setPointerCapture(e.pointerId);
    if (this.motion.needsPermission && !this.motion.granted) {
      this.motion.requestPermission().then((r) => {
        if (r === 'granted') this.toast('motion on — shake it');
      });
    }
    const [nx, ny] = this.ndc(e);
    const hit = this.pick(nx, ny);
    let st;
    if (hit && Math.max(hit.wL, hit.wR) > 0.10) {
      const side = hit.wL >= hit.wR ? 0 : 1;
      if (![...this.pointers.values()].some((p) => p.mode === 'grab' && p.side === side)) {
        st = {
          mode: 'grab', side, hitZ: hit.z,
          startW: this.worldAtZ(nx, ny, hit.z),
          baseX: [...this.phys[side].s1.x],
        };
        this.setPoke(side, [hit.x, hit.y, hit.z], 1.1);
      }
    }
    if (!st) st = { mode: 'shake', lastX: e.clientX, lastY: e.clientY, lastT: e.timeStamp, vx: 0, vy: 0 };
    st.downX = e.clientX; st.downY = e.clientY;
    this.pointers.set(e.pointerId, st);

    if (this.zen) {
      clearTimeout(this.longTimer);
      this.longTimer = setTimeout(() => this.setZenMode(false), 900);
    }
  }

  move(e) {
    const st = this.pointers.get(e.pointerId);
    if (!st) return;
    if (Math.hypot(e.clientX - st.downX, e.clientY - st.downY) > 12) clearTimeout(this.longTimer);

    if (st.mode === 'grab') {
      const [nx, ny] = this.ndc(e);
      const w = this.worldAtZ(nx, ny, st.hitZ);
      const S = this.getSettings();
      const R = derived(S).R;
      const maxS = R * 0.55;
      let dx = st.baseX[0] + (w[0] - st.startW[0]);
      let dy = st.baseX[1] + (w[1] - st.startW[1]);
      const m = Math.hypot(dx, dy);
      const soft = 1 / (1 + m / maxS);
      dx *= soft + (1 - soft) * (maxS / Math.max(m, 1e-5));
      dy *= soft + (1 - soft) * (maxS / Math.max(m, 1e-5));
      this.phys[st.side].grab = [dx, dy, st.baseX[2] * 0.5];
      this.setPoke(st.side, [w[0], w[1], st.hitZ], 1.1);
    } else {
      const dt = Math.max((e.timeStamp - st.lastT) / 1000, 0.008);
      const cmPerPx = this.cmPerPx();
      const vx = ((e.clientX - st.lastX) * cmPerPx) / dt;
      const vy = (-(e.clientY - st.lastY) * cmPerPx) / dt;
      const ax = -(vx - st.vx) / dt;
      const ay = -(vy - st.vy) / dt;
      this.addShake(clampMag(ax, 5000), clampMag(ay, 5000));
      st.vx = vx; st.vy = vy; st.lastX = e.clientX; st.lastY = e.clientY; st.lastT = e.timeStamp;
    }
  }

  up(e) {
    const st = this.pointers.get(e.pointerId);
    clearTimeout(this.longTimer);
    if (st && st.mode === 'grab') {
      this.phys[st.side].grab = null; // spring keeps its velocity -> fling
      this.setPoke(st.side, null, 0);
    }
    this.pointers.delete(e.pointerId);
  }

  cmPerPx() {
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = this.camera.position.z; // approx to z=0 plane
    const visH = 2 * dist * Math.tan(fov / 2);
    return visH / this.canvas.clientHeight;
  }
}

function clampMag(v, m) {
  return Math.max(-m, Math.min(m, v));
}
