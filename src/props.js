// Instanced street life: trees, palms, lamps, signals, sea-wall tetrapods. Everything is culled and LOD-sorted on the CPU each frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cityMat, G } from './gfx.js';
import { rnd } from './city.js';

const col = (g, hex) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };
export const tint = col;

export class Field { // many instances, few LODs, one draw each
  constructor(parent, items, lods, { pad = 9, shadowNear = 70 } = {}) { // items: {x,z,m:Matrix4}
    this.n = items.length; this.xz = new Float32Array(this.n * 2); this.mat = new Float32Array(this.n * 16); this.pad = pad; this.shadowNear = shadowNear;
    items.forEach((it, i) => { this.xz[i * 2] = it.x; this.xz[i * 2 + 1] = it.z; it.m.toArray(this.mat, i * 16); });
    this.lods = lods.map(({ geo, mat, max, cap, shadow = true }) => { let first = null; const parts = [].concat(geo).map((g, k) => { const m = new THREE.InstancedMesh(g, [].concat(mat)[k], Math.min(cap, this.n)); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.count = 0; if (first) m.instanceMatrix = first.instanceMatrix; else first = m; parent.add(m); return m; }); return { parts, max, cap: Math.min(cap, this.n) }; });
  }
  update(cam, dir, tanH) {
    const L = this.lods, c = L.map(() => 0), { xz, mat, pad, shadowNear } = this, cx = cam.position.x, cz = cam.position.z, dl = Math.hypot(dir.x, dir.z) || 1, dx = dir.x / dl, dz = dir.z / dl, far = L.at(-1).max, w = Math.min(4, tanH / Math.max(0.25, dl)) + 0.05;
    for (let i = 0; i < this.n; i++) {
      const x = xz[i * 2] - cx, z = xz[i * 2 + 1] - cz, d2 = x * x + z * z; if (d2 > far * far) continue; const d = Math.sqrt(d2);
      if (d > shadowNear) { const f = x * dx + z * dz; if (f < -pad || Math.abs(x * dz - z * dx) > f * w + pad * 2) continue; }
      let k = 0; while (d > L[k].max) k++; if (c[k] >= L[k].cap) continue;
      const a = L[k].parts[0].instanceMatrix.array, o = c[k]++ * 16, s = i * 16; for (let q = 0; q < 16; q++) a[o + q] = mat[s + q];
    }
    L.forEach((l, k) => { const im = l.parts[0].instanceMatrix; im.clearUpdateRanges(); if (c[k]) { im.addUpdateRange(0, c[k] * 16); im.needsUpdate = true; } for (const p of l.parts) { p.count = c[k]; p.visible = c[k] > 0; } });
  }
}

function leafTexture(kind) {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'); let s = kind === 'palm' ? 5 : 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  if (kind === 'palm') { g.translate(S / 2, 0); g.fillStyle = '#6a7a34'; g.fillRect(-4, 0, 8, S); for (let i = 0; i < 74; i++) for (const d of [-1, 1]) { const y = 10 + i * 6.6, l = (S / 2 - 8) * Math.sin(Math.min(1, 0.25 + i / 26) * 1.57) * (i > 60 ? (74 - i) / 14 : 1); g.fillStyle = `hsl(${76 + r() * 16},${36 + r() * 16}%,${20 + r() * 15}%)`; g.beginPath(); g.moveTo(0, y - 3); g.quadraticCurveTo(d * l * 0.6, y + 4, d * l, y + 40 + r() * 16); g.quadraticCurveTo(d * l * 0.5, y + 14, 0, y + 4); g.fill(); } }
  else for (let i = 0; i < 330; i++) { const a = r() * 6.283, R = Math.sqrt(r()) * S * 0.4, x = S / 2 + Math.cos(a) * R, y = S / 2 + Math.sin(a) * R, l = 20 + r() * 22; g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 2); const L = 15 + (i / 330) * 22 + r() * 8; g.fillStyle = `hsl(${74 + r() * 24},${24 + r() * 18}%,${L * 0.86}%)`; g.beginPath(); g.moveTo(-l / 2, 0); g.quadraticCurveTo(0, -l * 0.36, l / 2, 0); g.quadraticCurveTo(0, l * 0.36, -l / 2, 0); g.fill(); g.restore(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function treeGeo(cards, size, detail) {
  const wood = [], P = [], N = [], U = [], I = [];
  const limb = (a, b, r0, r1, seg = 7) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate(...a.clone().add(b).multiplyScalar(0.5).toArray()); wood.push(g); };
  const top = new THREE.Vector3(0.25, 3.3, 0.1); limb(new THREE.Vector3(0, -0.2, 0), top, 0.36, 0.25, detail ? 9 : 5); const tips = [];
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd(i) * 0.6, l = 2.6 + rnd(i + 5) * 1.3, tip = top.clone().add(new THREE.Vector3(Math.cos(a) * l, 1.7 + rnd(i + 9) * 1.7, Math.sin(a) * l)); tips.push(tip); if (detail || i % 2) limb(top, tip, 0.17, 0.06, detail ? 6 : 3); } tips.push(new THREE.Vector3(0.2, 6.6, 0));
  const c = new THREE.Vector3(0.1, 5.4, 0), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < cards; i++) {
    const t = tips[i % tips.length], a = rnd(i * 1.7) * 6.283, h = rnd(i * 2.3 + 4) * 2 - 1, R = 1.75 * Math.cbrt(0.35 + 0.65 * rnd(i + 0.3)), p = new THREE.Vector3(t.x + Math.cos(a) * R * Math.sqrt(1 - h * h), t.y + h * R * 0.72 + 0.35, t.z + Math.sin(a) * R * Math.sqrt(1 - h * h)); q.setFromEuler(e.set((rnd(i + 2) - 0.5) * 2.2, rnd(i + 3) * 6.283, (rnd(i + 4) - 0.5) * 1.6)); const s = size * (0.8 + rnd(i + 6) * 0.5), b = P.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const v = new THREE.Vector3(x * s, y * s, 0).applyQuaternion(q).add(p); P.push(v.x, v.y, v.z); const n = v.clone().sub(c); n.y = n.y * 1.3 + 0.8; n.normalize(); N.push(n.x, n.y, n.z); U.push(x * 0.5 + 0.5, y * 0.5 + 0.5); } I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const leaf = new THREE.BufferGeometry(); leaf.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); leaf.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); leaf.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); leaf.setIndex(I); return [mergeGeometries(wood), leaf];
}
function palmGeo(fronds, seg) {
  const wood = []; let p = new THREE.Vector3(), H = 8.4; for (let i = 0; i < seg; i++) { const n = new THREE.Vector3(Math.sin(((i + 1) / seg) * 1.3) * 0.75, ((i + 1) / seg) * H, 0), d = n.clone().sub(p), g = new THREE.CylinderGeometry(0.17 - i * 0.006, 0.2 - i * 0.006, d.length() * 1.02, 8, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((p.x + n.x) / 2, (p.y + n.y) / 2, 0); wood.push(g); p = n; }
  const P = [], N = [], U = [], I = []; for (let f = 0; f < fronds; f++) { const a = (f / fronds) * 6.283 * 2.4 + rnd(f), up = 0.95 - (f / fronds) * 1.25, L = 3.6 + rnd(f + 3) * 0.7, S = 5; for (let i = 0; i <= S; i++) { const t = i / S, d = t * L, y = p.y + 0.1 + d * up * 0.62 - t * t * L * 0.72, w = 0.62, cx = p.x + Math.cos(a) * d * 0.92, cz = p.z + Math.sin(a) * d * 0.92, sx = -Math.sin(a), sz = Math.cos(a); for (const s of [-1, 0, 1]) { P.push(cx + sx * s * w, y - Math.abs(s) * 0.26, cz + sz * s * w); N.push(sx * s * 0.6 + Math.cos(a) * 0.2, 0.85, sz * s * 0.6 + Math.sin(a) * 0.2); U.push(s * 0.5 + 0.5, 1 - t); } if (i) { const b = P.length / 3 - 6; for (const k of [0, 1]) I.push(b + k, b + k + 1, b + k + 4, b + k, b + k + 4, b + k + 3); } } }
  const leaf = new THREE.BufferGeometry(); leaf.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); leaf.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); leaf.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); leaf.setIndex(I); return [mergeGeometries(wood), leaf];
}

const SWAY = `#ifdef USE_INSTANCING
  { vec3 o_ = instanceMatrix[3].xyz; float k_ = smoothstep( 2., 9., transformed.y ) * ( .09 + .16 * uRain ); transformed.x += sin( uTime * 1.3 + o_.x * .3 + transformed.z * .8 ) * k_; transformed.z += cos( uTime * 1.1 + o_.z * .3 + transformed.x * .7 ) * k_; }
#endif`;

export function buildProps(city, scene, mask) {
  const leafMat = (kind) => cityMat(new THREE.MeshStandardMaterial({ map: leafTexture(kind), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.75, alphaToCoverage: true }), { key: 'leaf', vPars: 'uniform float uTime, uRain;', vPos: SWAY, surface: `sN = normalize( vWN ); sAO = .75; sTrans = 1.6; sRough = mix( .72, .35, uWet );
    { vec3 v_ = normalize( vWP - cameraPosition ); sEmi = diffuseColor.rgb * uSunCol * pow( max( dot( v_, uSunDir ), 0. ), 3. ) * .35 * ( 1. - uNight ); }` });
  const bark = cityMat(new THREE.MeshStandardMaterial({ color: 0x5c4a3a, roughness: 0.95 }), { key: 'bark', surface: `diffuseColor.rgb *= .55 + .8 * fbm( vec2( ( vWP.x + vWP.z ) * 7., vWP.y * 1.6 ) );` });
  const M = (x, z, s, r) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0.1, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r), new THREE.Vector3(s, s * (0.9 + rnd(x) * 0.25), s));
  const trees = city.trees.filter((t) => !t[2]).map(([x, z, , s]) => ({ x, z, m: M(x, z, s, rnd(x + z) * 6.28) })), palms = city.trees.filter((t) => t[2]).map(([x, z, , s]) => ({ x, z, m: M(x, z, s, rnd(x + z) * 6.28) }));
  const lm = leafMat('tree'), pm = leafMat('palm'), fields = [];
  fields.push(new Field(scene, trees, [{ geo: treeGeo(150, 0.95, true), mat: [bark, lm], max: 70, cap: 260 }, { geo: treeGeo(48, 1.6, false), mat: [bark, lm], max: 230, cap: 1400 }, { geo: treeGeo(16, 2.5, false), mat: [bark, lm], max: 1100, cap: 4200, shadow: false }]));
  fields.push(new Field(scene, palms, [{ geo: palmGeo(20, 7), mat: [bark, pm], max: 160, cap: 300 }, { geo: palmGeo(9, 3), mat: [bark, pm], max: 1200, cap: 1200, shadow: false }]));

  // street lamps
  const paint = cityMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), { key: 'paint', surface: `sEmi = diffuseColor.r > 1.5 ? uLampCol * uNight * 7. : vec3( 0. ); diffuseColor.rgb = min( diffuseColor.rgb, vec3( .9 ) );` });
  const pole = (h, arm) => { const a = [], p = (g, c) => a.push(col(g, c)); p(new THREE.CylinderGeometry(0.06, 0.1, h, 8).translate(0, h / 2, 0), 0x3c4a44); p(new THREE.CylinderGeometry(0.16, 0.18, 0.8, 8).translate(0, 0.4, 0), 0xb08a1a); p(new THREE.CylinderGeometry(0.04, 0.05, arm, 6).rotateX(Math.PI / 2 - 0.12).translate(0, h, arm / 2), 0x3c4a44); p(new THREE.BoxGeometry(0.26, 0.12, 0.7).translate(0, h + 0.1, arm), 0x4a4f50); const l = col(new THREE.BoxGeometry(0.2, 0.05, 0.56).translate(0, h + 0.03, arm), 0xffffff); l.attributes.color.array.fill(2); a.push(l); return mergeGeometries(a.map((g) => { g.deleteAttribute('uv'); return g; })); };
  const lamps = city.lamps.map(([x, z, , nx, nz]) => ({ x, z, m: new THREE.Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(x, 0.15, z) }));
  fields.push(new Field(scene, lamps, [{ geo: pole(7.6, 2.1), mat: paint, max: 750, cap: 1100 }], { pad: 6, shadowNear: 40 }));

  // pavement life: scooters nosed up to the shops, planters, crates and stools between the doors
  const life = [[], [], [], [], [], []], blocks = [], [mw] = city.mask, [X0, Z0] = city.bounds, flat = (x, z, r) => { for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) if (mask[Math.floor(z + b - Z0) * mw + Math.floor(x + a - X0)] !== 2) return false; return true; };
  const fits = (x, z, r) => !blocks.some((q) => Math.abs(q[0] - x) < 6 && Math.hypot(q[0] - x, q[1] - z) < r + q[2]), stand = (k, x, z, a, r, s = 1) => { life[k].push({ x, z, m: new THREE.Matrix4().compose(new THREE.Vector3(x, 0.15, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(s, s, s)) }); near.push([x, z, r]); }; let near = [];
  let qn = 0; for (const b of city.buildings) { if (b.lm || b.s === 'canopy' || b.h < 6) continue; near = []; const R = b.r; let ar = 0; R.forEach((p, i) => { const q = R[(i + 1) % R.length]; ar += p[0] * q[1] - q[0] * p[1]; }); const sg = ar > 0 ? 1 : -1;
    for (let i = 0; i < R.length; i++) { const a = R[i], c = R[(i + 1) % R.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 7) continue; const ux = (c[0] - a[0]) / l, uz = (c[1] - a[1]) / l, nx = uz * sg, nz = -ux * sg, bw = l / Math.max(1, Math.round(l / (b.s === 'deco' ? 3.5 : 2.9))), face = Math.atan2(nx, nz);
      for (let s = bw; s < l - bw * 0.5; s += bw) { const q = rnd(++qn * 1.31), x = a[0] + ux * s + nx * 0.5, z = a[1] + uz * s + nz * 0.5; if (q < 0.34 && flat(x + nx * 0.4, z + nz * 0.4, 0.5)) stand(q < 0.13 ? 3 : q < 0.24 ? 4 : 5, x, z, face + (rnd(qn + 0.4) - 0.5) * 0.5, 0.3, 0.9 + rnd(qn + 0.7) * 0.25); }
      if (l > 11 && rnd(qn + 0.2) < 0.42) { const n = 3 + Math.floor(rnd(qn + 0.6) * 6), s0 = 2 + rnd(qn + 0.9) * Math.max(0, l - 4 - n * 0.8); for (let k = 0; k < n; k++) { const s = s0 + k * 0.8, x = a[0] + ux * s + nx * 2.5, z = a[1] + uz * s + nz * 2.5; if (s < l - 1 && rnd(qn + k * 3.3) > 0.16 && flat(x, z, 1.5)) stand(Math.floor(rnd(qn + k * 1.7) * 3), x, z, face + Math.PI + 0.28 + (rnd(qn + k) - 0.5) * 0.16, 0.42); } } }
    blocks.push(...near); }
  const bits = (f) => { const a = []; f((g, c) => { const q = col(g, c); q.deleteAttribute('uv'); a.push(q); }); return mergeGeometries(a); }, cyl = (r0, r1, h, n = 10) => new THREE.CylinderGeometry(r0, r1, h, n), box = (x, y, z) => new THREE.BoxGeometry(x, y, z), B2 = (g, x, y, z) => g.translate(x, y, z);
  const scooter = (c) => bits((p) => { for (const z of [-0.6, 0.62]) { p(B2(new THREE.TorusGeometry(0.2, 0.055, 7, 16).rotateY(Math.PI / 2), 0, 0.25, z), 0x141414); p(B2(cyl(0.11, 0.11, 0.07).rotateZ(Math.PI / 2), 0, 0.25, z), 0x9a9a9a); } p(B2(new THREE.SphereGeometry(0.3, 12, 8).scale(0.62, 0.8, 1.25), 0, 0.5, -0.45), c); p(B2(box(0.3, 0.07, 0.6), 0, 0.27, 0.1), 0x1c1c1c); p(B2(box(0.36, 0.62, 0.06).rotateX(-0.22), 0, 0.58, 0.42), c); p(B2(new THREE.SphereGeometry(0.17, 10, 7).scale(0.8, 0.55, 1.1), 0, 0.44, 0.62), c); p(B2(box(0.27, 0.11, 0.72), 0, 0.78, -0.42), 0x17120f); p(B2(cyl(0.028, 0.028, 0.5, 6).rotateX(-0.22), 0, 0.82, 0.44), 0x333333); p(B2(cyl(0.02, 0.02, 0.62, 6).rotateZ(Math.PI / 2), 0, 1.03, 0.37), 0x222222); p(B2(new THREE.SphereGeometry(0.1, 10, 8).scale(1.1, 1, 0.8), 0, 0.98, 0.44), c); p(B2(cyl(0.062, 0.062, 0.03, 12).rotateX(Math.PI / 2), 0, 0.98, 0.53), 0xd8d8cc); for (const s of [-1, 1]) p(B2(cyl(0.05, 0.05, 0.015, 8).rotateX(Math.PI / 2), s * 0.27, 1.2, 0.36), 0x8a9296); p(B2(box(0.18, 0.09, 0.02), 0, 0.42, -0.83), 0xd8d2c0); p(B2(box(0.1, 0.06, 0.03), 0, 0.62, -0.82), 0x8a1410); });
  const planter = bits((p) => { p(B2(cyl(0.27, 0.2, 0.42, 14), 0, 0.21, 0), 0x9c5a3c); p(B2(cyl(0.29, 0.29, 0.06, 14), 0, 0.42, 0), 0xa8654a); p(B2(cyl(0.24, 0.24, 0.02, 12), 0, 0.45, 0), 0x2c1f16); for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.05 + 0.2 * rnd(i), h = 0.45 + rnd(i + 3) * 0.55, g = new THREE.ConeGeometry(0.085, 0.42, 4).scale(1, 1, 0.22).rotateX(0.5 + rnd(i + 7) * 0.7).rotateY(a); p(B2(g, Math.sin(a) * r, h, Math.cos(a) * r), [0x3f6b2a, 0x557f33, 0x2f5624][i % 3]); } });
  const crates = bits((p) => { const cr = (x, y, z, r, c) => { const w = 0.46, d = 0.32, h = 0.27, G = (g) => p(B2(g.rotateY(r), x, y, z), c); for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { G(box(w, 0.065, 0.02).translate(0, 0.05 + k * 0.09, (s * d) / 2)); G(box(0.02, 0.065, d).translate((s * w) / 2, 0.05 + k * 0.09, 0)); } p(B2(box(w - 0.03, h - 0.09, d - 0.03).rotateY(r), x, y + 0.11, z), 0x2a1c10); for (let k = 0; k < 6; k++) p(B2(new THREE.SphereGeometry(0.066, 7, 5), x + Math.cos(r) * ((k % 3) - 1) * 0.13 + Math.sin(r) * ((k > 2 ? 1 : -1) * 0.075), y + 0.22, z - Math.sin(r) * ((k % 3) - 1) * 0.13 + Math.cos(r) * ((k > 2 ? 1 : -1) * 0.075)), y > 0.5 ? 0xd8801c : 0xb43a1c); }; cr(0, 0, 0, 0.1, 0xb08850); cr(0.02, 0.28, 0, -0.08, 0x9a7440); cr(0, 0.56, 0.01, 0.16, 0xb89058); cr(0.5, 0, 0.05, 0.3, 0xa87e46); });
  const stools = bits((p) => { const st = (x, z, c) => { p(B2(cyl(0.16, 0.16, 0.035, 12), x, 0.44, z), c); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; p(B2(cyl(0.018, 0.022, 0.43, 5).rotateX(0.13 * Math.cos(a)).rotateZ(-0.13 * Math.sin(a)), x + Math.sin(a) * 0.14, 0.215, z + Math.cos(a) * 0.14), c); } }; st(0.32, 0.1, 0xb03028); st(-0.32, 0.18, 0x2a5a8a); p(B2(cyl(0.21, 0.21, 0.62, 14), 0, 0.31, -0.08), 0x2f5f7a); for (const y of [0.2, 0.42]) p(B2(new THREE.TorusGeometry(0.212, 0.012, 5, 16).rotateX(1.5708), 0, y, -0.08), 0x24485c); p(B2(cyl(0.045, 0.035, 0.09, 8), 0.06, 0.665, -0.05), 0xc8c0b0); });
  const matt = cityMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 }), { key: 'life', surface: 'float d_ = fbm( vWP.xz * 6. + vWP.y * 5. ); diffuseColor.rgb *= .72 + .5 * d_; sRough = mix( .38, .75, d_ );' });
  [scooter(0x9c2020), scooter(0xd8d4c8), scooter(0x24506a), planter, crates, stools].forEach((g, k) => fields.push(new Field(scene, life[k], [{ geo: g, mat: matt, max: k < 3 ? 120 : 85, cap: 220 }], { pad: 2, shadowNear: 24 })));

  // tetrapods and boulders along Marine Drive
  const leg = (r, d) => { const g = new THREE.CylinderGeometry(0.24, 0.42, 1.5, 7); g.translate(0, 0.75, 0); g.rotateX(r); g.rotateY(d); return g; }, tetra = mergeGeometries([leg(0, 0), leg(1.91, 0), leg(1.91, 2.094), leg(1.91, 4.189)]);
  const conc = cityMat(new THREE.MeshStandardMaterial({ color: 0x7d776c, roughness: 0.92 }), { key: 'tetra', surface: `diffuseColor.rgb *= ( .5 + .9 * fbm( vWP.xz * 1.7 + vWP.y ) ) * mix( vec3( .34, .4, .3 ), vec3( 1. ), smoothstep( -2.3, -1., vWP.y ) ); sRough = mix( .35, .95, smoothstep( -2.2, -1.2, vWP.y ) );` });
  const rocks = [], W = city.coast[0]; let k = 0; for (let i = 0; i + 1 < W.length; i++) { const [ax, az] = W[i], [bx, bz] = W[i + 1], l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l; if (az > 380) continue; for (let s = 0; s < l; s += 1.05) for (let r = 0; r < 4; r++) { const o = 0.9 + r * 1.35 + rnd(++k) * 0.7, x = ax + ((bx - ax) * s) / l + nx * o, z = az + ((bz - az) * s) / l + nz * o, m = new THREE.Matrix4().compose(new THREE.Vector3(x, -1.0 - r * 0.52 + rnd(k + 0.5) * 0.4, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(k + 1) * 6, rnd(k + 2) * 6, rnd(k + 3) * 6)), new THREE.Vector3().setScalar(0.85 + rnd(k + 4) * 0.4)); rocks.push({ x, z, m }); } }
  const lowT = new THREE.TetrahedronGeometry(1.15); fields.push(new Field(scene, rocks, [{ geo: tetra, mat: conc, max: 60, cap: 700, shadow: false }, { geo: lowT, mat: conc, max: 420, cap: 3500, shadow: false }], { pad: 3, shadowNear: 14 }));

  // traffic signals: poles are static, lamp colour comes from the per-junction phase
  const sig = [], heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, city.zebra.length * 3)); heads.frustumCulled = false; scene.add(heads);
  const sp = [], S = (g, c) => sp.push(col(g, c)); S(new THREE.CylinderGeometry(0.07, 0.09, 4.4, 8).translate(0, 2.2, 0), 0xc9a414); for (let i = 0; i < 4; i++) S(new THREE.CylinderGeometry(0.095, 0.095, 0.45, 8).translate(0, 0.45 + i * 0.95, 0), 0x111111); S(new THREE.BoxGeometry(0.4, 1.2, 0.26).translate(0, 4.3, 0), 0x101312); sp.forEach((g) => g.deleteAttribute('uv'));
  const m4 = new THREE.Matrix4(); city.signals = city.zebra.map(([x, z, dx, dz, w], i) => { // traffic arrives along -d and keeps left
    const lx = -dz, lz = dx, X = x + lx * (w / 2 + 0.7) * 1 + dx * 2.4, Z = z + lz * (w / 2 + 0.7) + dz * 2.4; sig.push({ x: X, z: Z, m: new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(X, 0.15, Z) }); for (let q = 0; q < 3; q++) heads.setMatrixAt(i * 3 + q, m4.makeTranslation(X + dx * 0.15, 4.83 - q * 0.38, Z + dz * 0.15)); return { x: X, z: Z, dx, dz, axis: Math.abs(dx) > Math.abs(dz) ? 0 : 1 }; });
  fields.push(new Field(scene, sig, [{ geo: mergeGeometries(sp), mat: paint, max: 420, cap: 500 }], { pad: 4, shadowNear: 30 }));
  const cc = new THREE.Color(), on = [[2.4, 0.12, 0.06], [2.2, 1.1, 0.05], [0.1, 1.9, 0.5]]; let last = -1;
  const phase = (t) => { const c = t % 26; return c < 11 ? [2, 0] : c < 13 ? [1, 0] : c < 24 ? [0, 2] : [0, 1]; }; // [x-axis, z-axis] : 0 red 1 amber 2 green
  return { fields, colliders: [...trees.map((t) => [t.x, t.z, 0.34]), ...palms.map((t) => [t.x, t.z, 0.22]), ...lamps.map((t) => [t.x, t.z, 0.16]), ...sig.map((t) => [t.x, t.z, 0.12]), ...blocks], phase,
    update(cam, dir, t) { const th = Math.tan((cam.fov * Math.PI) / 360) * cam.aspect; for (const f of fields) f.update(cam, dir, th); const ph = phase(t), key = ph[0] * 3 + ph[1]; if (key !== last) { last = key; city.signals.forEach((s, i) => { for (let q = 0; q < 3; q++) heads.setColorAt(i * 3 + q, ph[s.axis] === q ? cc.setRGB(...on[q]) : cc.setRGB(0.03, 0.03, 0.03)); }); heads.instanceColor.needsUpdate = true; } } };
}
