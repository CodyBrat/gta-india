// Arcade vehicle dynamics: bicycle-model steering over tyres that can only pull so hard, so fast turns slide and recover.
import { TYPES } from './vehicles.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class Car {
  constructor(type, x, z, yaw, color) { const T = TYPES[type]; Object.assign(this, { type, T, x, z, y: 0, yaw, vx: 0, vz: 0, w: 0, steer: 0, pitch: 0, roll: 0, spin: 0, health: 100, color: color ?? T.colors[Math.floor(Math.random() * T.colors.length)], head: 0, brake: false, slip: 0, rpm: 0.1 }); }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwd() { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }
  // Four independently sprung wheels carry the body. Wheels follow the ground exactly; the body catches up, overshoots and settles.
  ride(dt, world, f, onBump) {
    const T = this.T, s = Math.sin(this.yaw), c = Math.cos(this.yaw), R = T.wr, sf = world.surf(this.x, this.z), amp = sf === 1 ? 0.005 : sf === 2 ? 0.014 : 0.05, fresh = !this.wh; if (fresh) { this.wh = [0, 0, 0, 0]; this.up = [0, 0, 0, 0]; } const h = this.wh, V = [0, 0, 0, 0]; this.rgh = sf === 1 ? 0 : sf === 2 ? 0.55 : 1;
    for (let i = 0; i < 4; i++) { const sd = i & 1 ? 1 : -1, a = T.ax[i >> 1], x = this.x + sd * T.tw * c + a * s, z = this.z - sd * T.tw * s + a * c, g = world.tyre(x, z, R) + (Math.abs(f) > 0.3 ? world.rough(x, z, amp) : 0), o = h[i], lv = g > 0.1 ? 1 : g < 0.05 ? 0 : this.up[i]; h[i] = fresh ? g : Math.max(g, o - 2.4 * dt); V[i] = Math.max(-3, Math.min(5, (h[i] - o) / dt)); if (!fresh && lv !== this.up[i] && Math.abs(f) > 0.6) { const k = Math.min(1, Math.abs(f) / 13); if (lv) { this.vx *= 1 - 0.03 * k; this.vz *= 1 - 0.03 * k; this.w += sd * 0.16 * k * Math.sign(a * f); } onBump?.(k, lv, x, z); } this.up[i] = lv; }
    const wb = T.ax[1] - T.ax[0], tw = T.tw * 2, big = T.L > 6, W = big ? 9 : 12.5, Z = big ? 0.34 : 0.27, avg = (q) => (q[0] + q[1] + q[2] + q[3]) / 4, pit = (q) => (q[0] + q[1] - q[2] - q[3]) / 2 / wb, rol = (q) => (q[1] + q[3] - q[0] - q[2]) / 2 / tw; this.gy = avg(h);
    if (fresh) { this.y = this.gy; this.pitch = pit(h); this.roll = rol(h); this.vy = this.vp = this.vr = 0; return; }
    const sp = (x, v, tx, tv, w, z) => { v += (w * w * (tx - x) + 2 * z * w * (tv - v)) * dt; return [x + v * dt, v]; };
    [this.y, this.vy] = sp(this.y, this.vy, this.gy, avg(V), W, Z); this.y = Math.max(this.gy - 0.09, Math.min(this.gy + 0.17, this.y));
    [this.pitch, this.vp] = sp(this.pitch, this.vp, pit(h) + (this.ap || 0), pit(V) * 0.8, W * 0.92, Z); [this.roll, this.vr] = sp(this.roll, this.vr, rol(h) + (this.ar || 0), rol(V) * 0.8, W * 0.88, Z);
  }
  // Strong steady pull, steering that never asks for more than the tyres can hold, and a tail that swings out at speed and catches itself.
  // inp: throttle -1..1, steer -1..1, hand, stop (both pedals), hold { v, steer } for cruise
  step(dt, inp, world, wet, onHit, onBump) {
    const T = this.T, wb = T.ax[1] - T.ax[0], ease = (r) => 1 - Math.exp(-r * dt), s = Math.sin(this.yaw), c = Math.cos(this.yaw), thr = this.health <= 0 ? 0 : inp.throttle, hold = this.health > 0 && inp.hold, hand = !!inp.hand; let f = this.vx * s + this.vz * c, l = this.vx * c - this.vz * s; if (Math.abs(f) < 1e-9) f = 0; const f0 = f;
    const sf = world.surf(this.x, this.z), loose = sf >= 3 && sf !== 7 ? 1 : 0, g = (this.soft = this.soft === undefined ? loose : this.soft + (loose - this.soft) * ease(9)), tyre = (T.grip || 1) * (1 - wet * 0.28), grip = (10.4 - 3.8 * g) * tyre, drag = T.acc / (T.max * T.max) + 0.016 * g;
    // pedals
    this.brake = hand || (thr < 0 && f > 0) || (!!inp.stop && f > 0);
    if (inp.stop || (thr < 0 && f > 0) || (thr > 0 && f < 0)) { const m = grip * (inp.stop ? 1 : Math.abs(thr)) * dt; f -= clamp(f, -m, m); }
    else if (hold) { const d = hold.v - f; f += clamp(d, -(d < -2 ? grip : 5) * dt, 5 * dt); this.brake = d < -2; }
    else if (thr > 0) f += (T.acc * (1 - (3 / 11) * g) * thr - f * Math.abs(f) * drag) * dt;
    else if (thr < 0) f += (T.acc * (3.8 / 11) * thr - f * Math.abs(f) * 0.11) * dt;
    else { const m = Math.max(0.7, 1.85 + 1.6 * g + drag * f * f) * dt; f -= clamp(f, -m, m); }
    if (hand) { const m = grip * 0.6 * dt; f -= clamp(f, -m, m); }
    // steering: the quicker the car, the smaller the lock; above 9 m/s it may ask for a little more than the tyres have, which is the slide
    const slide = hold ? 0 : hand ? clamp((Math.abs(f0) - 3) / 6, 0, 1) : clamp((f0 - 9) / 10, 0, 1), side = grip + 5 * slide * tyre, lock = Math.min(0.51, Math.atan((wb * (side + 12 * slide * tyre)) / (f0 * f0 + 5)));
    this.steer += ((hold ? clamp(hold.steer, -lock, lock) : inp.steer * lock) - this.steer) * ease(11); this.w += ((f * Math.tan(this.steer)) / wb - this.w) * ease(14);
    // the body turns first, the old direction of travel is left over as sideways speed, and the tyres pull it back in
    const turn = this.w * dt, l0 = l; this.yaw += turn; l -= f * turn; if (hand) f += l0 * turn; const pull = (hand ? grip * 0.42 : side + 1.6 * slide * Math.abs(l)) * dt; l += clamp((this.w * wb * 0.5 - l) * ease(21 - 10 * g), -pull, pull); this.slip = Math.abs(l);
    const s2 = Math.sin(this.yaw), c2 = Math.cos(this.yaw); this.vx = s2 * f + c2 * l; this.vz = c2 * f - s2 * l; this.x += this.vx * dt; this.z += this.vz * dt; this.spin += (f / T.wr) * dt;
    // the body squats, dives and leans out of the turn; ride() gives it the springs
    this.ap = (this.ap || 0) + (clamp(-(f - f0) / dt, -15, 15) * 0.004 - (this.ap || 0)) * ease(9); this.ar = (this.ar || 0) + (clamp(this.w * f * 0.006, -0.11, 0.11) - (this.ar || 0)) * ease(7); this.ride(dt, world, f, onBump); this.rpm += (0.12 + (Math.abs(f) % (T.max / 4.2)) / (T.max / 4.2) * 0.7 * (Math.abs(f) > 0.5 ? 1 : 0) + Math.abs(thr) * 0.18 - this.rpm) * Math.min(1, dt * 7);
    this.walls(world, onHit);
  }
  // Walls take only the speed that goes into them, so a glancing hit slides along.
  walls(world, onHit) { const T = this.T, r = T.w * 1.02, n = T.L > 6 ? 5 : 3, h = T.L / 2 - r; for (let i = 0; i < n; i++) { const o = -h + (2 * h * i) / (n - 1), sx = Math.sin(this.yaw), cz = Math.cos(this.yaw), p = { x: this.x + sx * o, z: this.z + cz * o }, px = p.x, pz = p.z; world.collide(p, r, (nx, nz) => { const v = this.vx * nx + this.vz * nz; if (v < 0) { this.vx -= nx * v; this.vz -= nz * v; onHit?.(-v, px, pz); } }); this.x += p.x - px; this.z += p.z - pz; } }
  // Vehicle against vehicle, treated as two short rows of circles
  static bump(a, b, onHit) { const R = (a.T.L + b.T.L) / 2 + 0.5; if (Math.abs(a.x - b.x) > R || Math.abs(a.z - b.z) > R) return; const ma = a.T.mass, mb = b.T.mass, na = a.T.L > 6 ? 5 : 3, nb = b.T.L > 6 ? 5 : 3; for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) { const ha = a.T.L / 2 - a.T.w, hb = b.T.L / 2 - b.T.w, oa = -ha + (2 * ha * i) / (na - 1), ob = -hb + (2 * hb * j) / (nb - 1), ax = a.x + Math.sin(a.yaw) * oa, az = a.z + Math.cos(a.yaw) * oa, bx = b.x + Math.sin(b.yaw) * ob, bz = b.z + Math.cos(b.yaw) * ob, dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), r = a.T.w + b.T.w; if (d >= r || d < 1e-4) continue; const nx = dx / d, nz = dz / d, q = r - d, k = mb / (ma + mb); a.x += nx * q * k; a.z += nz * q * k; b.x -= nx * q * (1 - k); b.z -= nz * q * (1 - k); const v = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz; if (v < 0) { const J = -1.3 * v / (1 / ma + 1 / mb); a.vx += (nx * J) / ma; a.vz += (nz * J) / ma; b.vx -= (nx * J) / mb; b.vz -= (nz * J) / mb; a.w += clamp((Math.cos(a.yaw) * nx - Math.sin(a.yaw) * nz) * oa * J * 0.1 / ma, -1.6, 1.6); b.w -= clamp((Math.cos(b.yaw) * nx - Math.sin(b.yaw) * nz) * ob * J * 0.1 / mb, -1.6, 1.6); onHit?.(-v, (ax + bx) / 2, (az + bz) / 2); } } }
}
