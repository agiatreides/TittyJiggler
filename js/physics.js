// Spring physics + device motion. Units: cm, seconds.
// Each breast: primary damped spring (gravity deviation + inertial impulses)
// and a secondary higher-frequency spring chasing the primary (tissue ripple).
// Realism-capped: nonlinear stiffening near max excursion (Cooper's ligaments).

const G = 9.81; // m/s^2

class Spring3 {
  constructor() {
    this.x = [0, 0, 0];
    this.v = [0, 0, 0];
  }
  step(dt, omega, zeta, drive, xMax) {
    const k = omega * omega;
    const c = 2 * zeta * omega;
    const x = this.x, v = this.v;
    const m2 = (x[0] * x[0] + x[1] * x[1] + x[2] * x[2]) / (xMax * xMax);
    const stiff = 1 + 6 * m2 * m2;
    const mv = Math.hypot(v[0], v[1], v[2]);
    for (let i = 0; i < 3; i++) {
      // linear + quadratic drag: flesh dissipates fast at speed, settles soft
      const a = -k * stiff * x[i] - c * v[i] - v[i] * mv * 0.012 + (drive ? drive[i] : 0);
      v[i] += a * dt;
      x[i] += v[i] * dt;
    }
    const m = Math.hypot(x[0], x[1], x[2]);
    if (m > xMax) {
      const s = xMax / m;
      for (let i = 0; i < 3; i++) { x[i] *= s; v[i] *= 0.85; }
    }
  }
}

export class BreastPhysics {
  constructor(tune) {
    this.tune = tune; // small L/R asymmetry so the pair never moves in lockstep
    this.s1 = new Spring3();
    this.s2 = new Spring3();
    this.grab = null; // [x,y,z] target while grabbed
    this.f1 = 3.0;
    this.zeta1 = 0.16;
    this.xMax = 3.6;
  }
  setParams(S, R) {
    this.f1 = (2.4 + 2.0 * S.firm) * Math.pow(S.size, -0.30) * this.tune;
    // flesh, not rubber: heavily damped — one overshoot, maybe two, never four
    this.zeta1 = 0.34 + 0.18 * S.firm;
    this.xMax = R * 0.45;
  }
  step(dt, drive) {
    const w1 = 2 * Math.PI * this.f1;
    if (this.grab) {
      const wg = 2 * Math.PI * 7.0;
      const kg = wg * wg;
      const d = [kg * this.grab[0], kg * this.grab[1], kg * this.grab[2]];
      this.s1.step(dt, wg, 1.0, d, this.xMax * 1.25);
    } else {
      this.s1.step(dt, w1, this.zeta1, drive, this.xMax);
    }
    // secondary chases 42% of primary at ~2.2x frequency
    const w2 = w1 * 2.2;
    const k2 = w2 * w2;
    const t = this.s1.x;
    this.s2.step(dt, w2, 0.38, [k2 * t[0] * 0.42, k2 * t[1] * 0.42, k2 * t[2] * 0.42], this.xMax * 0.5);
    // s2 uniform holds the *difference* (ripple around the primary)
  }
  ripple() {
    const a = this.s2.x, b = this.s1.x;
    return [a[0] - b[0] * 0.42, a[1] - b[1] * 0.42, a[2] - b[2] * 0.42];
  }
  speed() {
    const v = this.s1.v;
    return Math.hypot(v[0], v[1], v[2]);
  }
}

export class MotionInput {
  constructor() {
    this.gLP = [0, -G, 0];   // estimated gravity, screen frame, m/s^2
    this.hpLP = [0, 0, 0];   // slow tracker for high-pass
    this.imp = [0, 0, 0];    // accumulated impulse accel, screen frame
    this.active = false;
    this.needsPermission = typeof DeviceMotionEvent !== 'undefined'
      && typeof DeviceMotionEvent.requestPermission === 'function';
    // Apple reports accelerationIncludingGravity with sign opposite to spec
    this.flip = this.needsPermission ? -1 : 1;
    this.granted = !this.needsPermission;
    this.extraAngle = 0; // +90 when the stage is CSS-rotated to force landscape
    this._handler = (e) => this._onMotion(e);
  }
  async requestPermission() {
    if (!this.needsPermission) { this.start(); return 'granted'; }
    try {
      const r = await DeviceMotionEvent.requestPermission();
      if (r === 'granted') { this.granted = true; this.start(); }
      return r;
    } catch (_) {
      return 'error';
    }
  }
  start() {
    if (this.active || !this.granted) return;
    window.addEventListener('devicemotion', this._handler);
    this.active = true;
  }
  _screenMap(x, y) {
    let a = 0;
    if (screen.orientation && typeof screen.orientation.angle === 'number') a = screen.orientation.angle;
    else if (typeof window.orientation === 'number') a = window.orientation;
    a += this.extraAngle;
    const r = a * Math.PI / 180;
    const ca = Math.cos(r), sa = Math.sin(r);
    return [x * ca + y * sa, y * ca - x * sa];
  }
  _onMotion(e) {
    const ag = e.accelerationIncludingGravity;
    if (!ag || ag.x === null) return;
    const f = this.flip;
    const [sx, sy] = this._screenMap(ag.x * f, ag.y * f);
    const sz = ag.z * f;
    const dt = Math.min((e.interval || 16) / (e.interval > 1 ? 1000 : 1), 0.05) || 0.016;
    const aG = dt / (0.5 + dt);   // gravity lowpass ~0.5s
    const aH = dt / (0.22 + dt);  // high-pass tracker ~0.22s
    const s = [sx, sy, sz];
    for (let i = 0; i < 3; i++) {
      this.gLP[i] += (-s[i] - this.gLP[i]) * aG; // gravity = -reaction
      this.hpLP[i] += (s[i] - this.hpLP[i]) * aH;
      this.imp[i] += (s[i] - this.hpLP[i]);
    }
    this._n = (this._n || 0) + 1;
  }
  // drive accel in cm/s^2 for this frame, screen frame; consumes impulses
  consumeDrive() {
    const dev = [
      (this.gLP[0] - 0) * 100,
      (this.gLP[1] + G) * 100,
      (this.gLP[2] - 0) * 100,
    ];
    const n = Math.max(this._n || 0, 1);
    const out = [
      dev[0] - (this.imp[0] / n) * 100 * 0.9,
      dev[1] - (this.imp[1] / n) * 100 * 0.9,
      dev[2] - (this.imp[2] / n) * 100 * 0.9,
    ];
    this.imp = [0, 0, 0];
    this._n = 0;
    return out;
  }
}

export class Haptics {
  constructor() {
    this.cool = 0;
    this.ok = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  }
  update(dt, speed) {
    this.cool -= dt;
    if (!this.ok || this.cool > 0) return;
    if (speed > 26) {
      try { navigator.vibrate(Math.min(24, Math.round(6 + speed * 0.3))); } catch (_) {}
      this.cool = 0.18;
    }
  }
}
