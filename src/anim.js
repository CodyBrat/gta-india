// Procedural animation on top of the authored clips. Order each frame:
// clip -> inertialization -> additive body mechanics -> stride warping and foot locking -> hand IK.
import * as THREE from 'three';
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), clamp = THREE.MathUtils.clamp, UP = new THREE.Vector3(0, 1, 0);
const a_ = V(), b_ = V(), c_ = V(), d_ = V(), n_ = V(), p_ = V(), q_ = Q(), q2 = Q(), q3 = Q();
export const canon = (s) => s.toLowerCase().replace(/^def-?/, '').replace(/[._-]/g, '');

// exact critically damped spring towards zero
export const decay = (s, half, dt) => { const y = 1.3863 / half, e = Math.exp(-y * dt), j = s.v + s.x * y; s.x = e * (s.x + j * dt); s.v = e * (s.v - j * y * dt); return s.x; };
class Spring { constructor(f, z) { this.x = 0; this.v = 0; this.w = f * 6.283; this.z = z; } to(t, dt) { const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (this.w * this.w * (t - this.x) - 2 * this.z * this.w * this.v) * h; this.x += this.v * h; } return this.x; } }

const GAIT = { Walk_Loop: [0.72, 1.4], Jog_Fwd_Loop: [0.8, 1.25], Sprint_Loop: [0.92, 1.12] };

export class Animator {
  constructor(hero, clips, world) {
    this.root = hero.root; this.mixer = hero.mixer; this.clips = clips; this.world = world; this.b = {}; this.list = [];
    hero.root.traverse((o) => { if (o.isBone) { this.b[canon(o.name)] = o; this.list.push({ o, raw: o.quaternion.clone(), out: o.quaternion.clone(), prev: o.quaternion.clone(), off: V(), vel: V() }); } });
    this.hip = { raw: this.b.hips.position.clone(), out: this.b.hips.position.clone(), prev: this.b.hips.position.clone(), off: V(), vel: V() };
    this.half = 0.08; this.acts = {}; this.info = {}; this.t = 0; this.freeze = 0; this.lastDt = 0.016;
    this.feet = ['l', 'r'].map((s) => ({ s, foot: this.b['foot' + s], shin: this.b['shin' + s], thigh: this.b['thigh' + s], lock: V(), w: 0, on: false, pos: V() }));
    this.pitch = new Spring(2.4, 0.85); this.rollS = new Spring(2.6, 0.8); this.headS = new Spring(2.0, 0.5); this.headY = new Spring(2.2, 0.5); this.armS = new Spring(2.6, 0.38); this.armY = new Spring(2.8, 0.36); this.land = new Spring(3.1, 0.62); this.crouch = 0; this.tuck = 0; this.chain = null; this.hands = { l: { w: 0, p: V(), n: V() }, r: { w: 0, p: V(), n: V() } }; this.yawRate = 0; this.lastYaw = 0; this.lastV = 0;
    for (const n of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Idle_Loop', 'Punch_Jab', 'Punch_Cross']) this.measure(n);
    this.set('Idle_Loop', { snap: true });
  }
  action(n) { return (this.acts[n] ||= this.mixer.clipAction(this.clips[n])); }
  // Reads ground speed, foot contacts and strike timing straight from the clip, so nothing is tuned by hand.
  measure(n) {
    const N = 64, c = this.clips[n], r = (this.info[n] = { dur: c.duration, contact: [[], []], start: 0, speed: 0 }), P = [[], []], H = { l: [], r: [] }; this.mixer.stopAllAction(); this.action(n).reset().play(); this.root.position.set(0, 0, 0); this.root.quaternion.identity();
    for (let i = 0; i < N; i++) { this.mixer.setTime((i / N) * c.duration); this.root.updateMatrixWorld(true); this.feet.forEach((f, k) => P[k].push(f.foot.getWorldPosition(V()))); for (const s of ['l', 'r']) H[s].push(this.b['hand' + s].getWorldPosition(V())); }
    const dt = c.duration / N, sp = []; P.forEach((A, k) => { const lo = Math.min(...A.map((p) => p.y)); A.forEach((p, i) => { const v = (A[(i + 1) % N].z - A[(i + N - 1) % N].z) / (2 * dt), on = p.y < lo + 0.055 && (n === 'Idle_Loop' || v < -0.3); r.contact[k][i] = on; if (on && n !== 'Idle_Loop') sp.push(-v); }); });
    sp.sort((x, y) => x - y); r.speed = sp.length ? sp[Math.floor(sp.length * 0.55)] : 1; r.start = Math.max(0, r.contact[0].findIndex((on, i) => on && !r.contact[0][(i + N - 1) % N])) / N; r.ankle = Math.min(...P[0].map((p) => p.y));
    let best = -9; for (const s of ['l', 'r']) H[s].forEach((p, i) => { if (p.z > best) { best = p.z; r.strike = (i / N) * c.duration; r.hand = s; r.reach = p.z; r.fistY = p.y; } });
  }
  set(n, { snap = false, half = 0.08, from = 0, once = false, rate = 1 } = {}) {
    if (this.cur === n && !once) return; const old = this.cur, ph = this.phase; this.mixer.stopAllAction(); const a = this.action(n); a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = once; a.timeScale = rate; a.play(); this.cur = n;
    a.time = GAIT[n] && GAIT[old] ? ((ph + this.info[n].start) % 1) * this.clips[n].duration : from; // gaits change with the same foot forward
    if (!snap) { this.half = half; this.trans = true; }
  }
  get phase() { const i = this.info[this.cur]; return i ? (this.acts[this.cur].time / i.dur - i.start + 1) % 1 : 0; }
  get time() { return this.acts[this.cur].time; }

  // ---- small helpers working in world space ----
  turn(bone, axis, ang) { if (Math.abs(ang) < 1e-5) return; this.turnQ(bone, q_.setFromAxisAngle(axis, ang)); }
  turnQ(bone, dq) { bone.parent.getWorldQuaternion(q2); q3.copy(q2).invert().multiply(dq).multiply(q2); bone.quaternion.premultiply(q3); }
  ik(a, b, c, target, hint, keep = true) { // analytic two-bone solve that preserves the end bone's facing
    a.updateWorldMatrix(true, true); const A = a.getWorldPosition(a_), B = b.getWorldPosition(b_), C = c.getWorldPosition(c_), la = A.distanceTo(B), lb = B.distanceTo(C), end = keep ? c.getWorldQuaternion(Q()) : null, T = target; n_.copy(T).sub(A); const d = clamp(n_.length(), Math.abs(la - lb) + 0.01, la + lb - 0.004); n_.normalize();
    p_.copy(B).sub(A).addScaledVector(n_, -d_.copy(B).sub(A).dot(n_)); p_.addScaledVector(hint, 0.06); p_.addScaledVector(n_, -p_.dot(n_)).normalize(); const ca = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1), sa = Math.sqrt(1 - ca * ca), nb = A.clone().addScaledVector(n_, la * ca).addScaledVector(p_, la * sa), nt = A.clone().addScaledVector(n_, d);
    this.turnQ(a, q_.setFromUnitVectors(B.clone().sub(A).normalize(), nb.clone().sub(A).normalize())); a.updateWorldMatrix(false, true); const B2 = b.getWorldPosition(V()), C2 = c.getWorldPosition(V()); this.turnQ(b, q_.setFromUnitVectors(C2.sub(B2).normalize(), nt.sub(B2).normalize())); b.updateWorldMatrix(false, true); if (keep) { b.getWorldQuaternion(q2); c.quaternion.copy(q2.invert().multiply(end)); c.updateWorldMatrix(false, true); }
  }

  // P: {x,y,z,yaw,v}; st: {air, roll, pitch, ground(x,z), accel}
  update(dt, P, st) {
    dt = Math.max(dt, 1e-4); let ad = dt; if (this.freeze > 0) { this.freeze -= dt; ad = 0; } // hit-stop
    const g = GAIT[this.cur], inf = this.info[this.cur]; let warp = 1; if (g) { const r = clamp(P.v / inf.speed, g[0], g[1]); this.acts[this.cur].timeScale = r; warp = clamp(P.v / (inf.speed * r), 0.6, 1.5); } this.warp = warp;
    // put the untouched clip pose back first: the mixer skips bones whose value did not change
    for (const l of this.list) l.o.quaternion.copy(l.raw); this.b.hips.position.copy(this.hip.raw); this.mixer.update(ad); for (const l of this.list) l.raw.copy(l.o.quaternion); this.hip.raw.copy(this.b.hips.position);

    // INERTIALIZATION: on a switch, keep the old pose's offset and velocity and let both die out, instead of blending two clips
    if (this.trans) { this.trans = false; for (const l of this.list) { this.rv(l.off, q_.copy(l.out).multiply(q2.copy(l.raw).invert())); this.rv(l.vel, q_.copy(l.out).multiply(q2.copy(l.prev).invert())).divideScalar(this.lastDt).clampLength(0, 14); } const h = this.hip; h.off.copy(h.out).sub(h.raw); h.vel.copy(h.out).sub(h.prev).divideScalar(this.lastDt); }
    const y = 1.3863 / this.half, e = Math.exp(-y * dt), dk = (o) => { d_.copy(o.vel).addScaledVector(o.off, y); o.off.addScaledVector(d_, dt).multiplyScalar(e); o.vel.addScaledVector(d_, -y * dt).multiplyScalar(e); };
    for (const l of this.list) { dk(l); const a = l.off.length(); if (a > 1e-4) l.o.quaternion.premultiply(q_.setFromAxisAngle(d_.copy(l.off).divideScalar(a), a)); l.prev.copy(l.out); l.out.copy(l.o.quaternion); } dk(this.hip); this.b.hips.position.add(this.hip.off); this.hip.prev.copy(this.hip.out); this.hip.out.copy(this.b.hips.position); this.lastDt = dt;

    // ADDITIVE LEAN: into acceleration and into the turn, from the ankles up
    const yr = Math.atan2(Math.sin(P.yaw - this.lastYaw), Math.cos(P.yaw - this.lastYaw)) / dt; this.lastYaw = P.yaw; this.yawRate += (clamp(yr, -7, 7) - this.yawRate) * Math.min(1, dt * 12); const acc = clamp((P.v - this.lastV) / dt, -22, 22); this.lastV = P.v; const lp = this.pitch.to(clamp(acc * 0.012 + P.v * 0.008, -0.17, 0.22), dt), lr = this.rollS.to(clamp(-this.yawRate * P.v * 0.013, -0.3, 0.3), dt);
    this.root.position.set(P.x, P.y, P.z); this.root.rotation.set(lp * 0.55 + (st.pitch || 0), P.yaw, lr * 0.75 + (st.roll || 0), 'YXZ'); this.root.updateMatrixWorld(true);
    const B = this.b, F = V().set(Math.sin(P.yaw), 0, Math.cos(P.yaw)), R = V().set(Math.cos(P.yaw), 0, -Math.sin(P.yaw)), sp = [B.spine001, B.spine002, B.spine003];
    // knees soak up anticipation and landings
    const drop = this.crouch + Math.max(-0.05, this.land.to(0, dt)); this.lift(-drop); this.turn(sp[0], R, drop * 0.75 + lp * 0.45); this.turn(sp[2], F, lr * -0.3);
    // COUNTER-ROTATION: pelvis swings with the leading leg, ribcage answers the other way, head stays level
    if (g) { const k = clamp(P.v / 6.4, 0, 1), s = Math.sin(this.phase * 6.283 + 1.1) * (0.045 + 0.085 * k); this.turn(B.hips, UP, s); this.turn(sp[0], UP, -s * 0.9); this.turn(sp[1], UP, -s * 0.7); this.turn(sp[2], UP, -s * 0.6); this.turn(B.neck, UP, s * 1.0); }
    // KINETIC CHAIN: each link fires just after the one below it and overshoots
    if (this.chain) { const c = this.chain, t = this.time - c.at, pulse = (lag, w) => { const x = (t - lag) / w; return x < -1 ? 0 : x < 0 ? -0.35 * Math.sin((x + 1) * Math.PI) : Math.exp(-x * 1.7) * Math.sin(Math.min(x, 1.9) * 1.654) * 1.25; }; this.turn(B.hips, UP, c.dir * 0.3 * pulse(-0.15, 0.13)); this.turn(sp[0], UP, c.dir * 0.17 * pulse(-0.11, 0.12)); this.turn(sp[2], UP, c.dir * 0.24 * pulse(-0.07, 0.11)); this.turn(B['shoulder' + c.hand], UP, c.dir * 0.16 * pulse(-0.035, 0.09)); this.turn(B.neck, UP, -c.dir * 0.3 * pulse(-0.07, 0.11)); if (t > 0.6) this.chain = null; }
    // OVERLAPPING ACTION: head and arms are heavy, so they arrive late and settle
    const hp = this.headS.to(clamp(-acc * 0.009 + drop * 0.9, -0.24, 0.3), dt), hy = this.headY.to(clamp(this.yawRate * 0.06, -0.35, 0.35), dt), ap = this.armS.to(clamp(-acc * 0.016 - (st.vy || 0) * 0.05, -0.5, 0.6), dt), ay = this.armY.to(clamp(-this.yawRate * 0.05, -0.35, 0.35), dt); this.turn(B.neck, R, hp - lp * 0.5); this.turn(B.head, UP, hy); if (!this.chain) for (const s of ['l', 'r']) { this.turn(B['upperarm' + s], R, -ap * 0.45); this.turn(B['upperarm' + s], F, (s === 'l' ? 1 : -1) * Math.abs(ap) * 0.25 + ay * 0.4); this.turn(B['forearm' + s], R, -ap * 0.5); }
    if (this.tuck > 0.01) for (const f of this.feet) { this.turn(f.thigh, R, -this.tuck * (f.s === 'l' ? 1.15 : 0.85)); this.turn(f.shin, R, this.tuck * 1.25); }
    this.root.updateMatrixWorld(true);

    // STRIDE WARPING and FOOT LOCKING
    const hipW = B.hips.getWorldPosition(V()), idx = inf ? Math.floor(((this.time / inf.dur) % 1) * 64) % 64 : 0; let low = 0; const plan = !st.air && !st.noFeet && inf && (g || this.cur === 'Idle_Loop' || this.chain);
    for (let k = 0; k < 2; k++) { const f = this.feet[k], at = f.foot.getWorldPosition(f.pos); f.go = false; if (!plan) { f.w *= Math.exp(-dt * 18); f.on = false; continue; }
      if (g && Math.abs(warp - 1) > 0.01) at.addScaledVector(F, d_.copy(at).sub(hipW).dot(F) * (warp - 1)); const on = this.chain ? true : inf.contact[k][idx]; if (on && !f.on) f.lock.copy(at); f.on = on; const slip = Math.hypot(f.lock.x - at.x, f.lock.z - at.z); if (slip > (g ? 0.4 : 0.3)) { f.lock.lerp(at, Math.min(1, dt * 14)); } f.w += ((on ? 1 : 0) - f.w) * Math.min(1, dt * (on ? 30 : 13)); f.slip = slip;
      at.x += (f.lock.x - at.x) * f.w; at.z += (f.lock.z - at.z) * f.w; const gy = st.ground(at.x, at.z) - P.y; at.y += gy * (on ? 1 : 0.6); if (on) low = Math.min(low, gy); f.go = true; }
    if (plan) { const reach = Math.max(0, (warp - 1) * 0.09); this.hipDrop = (this.hipDrop || 0) + (low - reach - (this.hipDrop || 0)) * Math.min(1, dt * 14); this.lift(this.hipDrop); this.root.updateMatrixWorld(true); for (const f of this.feet) if (f.go) this.ik(f.thigh, f.shin, f.foot, f.pos, F); }
    // HAND IK, palm turned onto the surface normal
    for (const s of ['l', 'r']) { const h = this.hands[s]; if (h.w < 0.01) continue; const hand = B['hand' + s], cur = hand.getWorldPosition(V()).lerp(h.p, h.w); this.ik(B['upperarm' + s], B['forearm' + s], hand, cur, V().copy(R).multiplyScalar(s === 'l' ? 1 : -1).addScaledVector(UP, -0.6)); if (h.n.lengthSq() > 0.1) { const mid = B['fmiddle01' + s]; if (mid) { const dir = mid.getWorldPosition(V()).sub(hand.getWorldPosition(V())).normalize(), flat = dir.clone().addScaledVector(h.n, -dir.dot(h.n)); if (flat.lengthSq() > 0.02) this.turnQ(hand, Q().slerp(q_.setFromUnitVectors(dir, flat.normalize()), h.w)); } } }
    this.root.updateMatrixWorld(true);
  }
  lift(y) { if (Math.abs(y) < 1e-4) return; const h = this.b.hips, w = h.getWorldPosition(V()); w.y += y; h.position.copy(h.parent.worldToLocal(w)); h.updateMatrixWorld(true); }
  rv(out, q) { if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); const s = Math.hypot(q.x, q.y, q.z); return s < 1e-6 ? out.set(0, 0, 0) : out.set(q.x, q.y, q.z).multiplyScalar((2 * Math.atan2(s, q.w)) / s); }
}
