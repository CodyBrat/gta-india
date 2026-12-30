// Hand-built silhouettes for the historic buildings, placed on their real footprints.
import * as THREE from 'three';
const C = (h) => new THREE.Color(h).multiplyScalar(0.8);

export function buildLandmarks(city, root) {
  const { PLAIN, TANK } = root.styles, GO = 1, by = (lm) => city.buildings.find((b) => b.lm === lm);
  const frame = (b) => { // centre, axis of the longest wall, extents along it
    const r = b.r; let best = 0, ax = [1, 0]; r.forEach((p, i) => { const q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; ax = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; } });
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const p of r) { const u = p[0] * ax[0] + p[1] * ax[1], v = -p[0] * ax[1] + p[1] * ax[0]; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const near = (x, z) => r.reduce((m, p) => { const d = Math.hypot(p[0] - x, p[1] - z); return d < m[0] ? [d, p] : m; }, [1e9, null])[1]; // towers must stand on a real corner of the footprint
    return { corner(s, t) { return near(...this.at(s, t)); }, ax, rot: Math.atan2(ax[1], ax[0]), L: u1 - u0, W: v1 - v0, at: (s, t) => { const u = u0 + (u1 - u0) * s, v = v0 + (v1 - v0) * t; return [u * ax[0] - v * ax[1], u * ax[1] + v * ax[0]]; } };
  };
  const dome = (B, x, y, z, r, h, col, st = PLAIN, seed = 1.4, ribs = 24) => B.lathe(x, y, z, [[r * 1.08, 0], [r * 1.08, r * 0.14], [r, r * 0.16], [r * 1.02, h * 0.22], [r * 0.95, h * 0.42], [r * 0.78, h * 0.62], [r * 0.5, h * 0.8], [r * 0.2, h * 0.93], [0.12, h], [0.1, h * 1.22], [0, h * 1.24]], ribs, st, seed, col);
  const spire = (B, x, y, z, r, h, col, seg = 8) => B.lathe(x, y, z, [[r * 1.15, 0], [r * 1.15, r * 0.25], [r, r * 0.3], [r * 0.45, h * 0.6], [0.06, h], [0, h * 1.02]], seg, PLAIN, 1.6, col);
  const tower = (B, x, z, r, h, cap, col, capC, seg = 8) => { // buttressed turret: windowed shaft, corbelled gallery, slim stone spire with pinnacles
    B.prism(x, z, r, seg, 0, h, GO, 0.3, col, 0, 1); for (const [y, k, t] of [[4, 1.12, 0.4], [h * 0.66, 1.14, 0.45], [h - 0.5, 1.22, 0.7]]) B.lathe(x, y, z, [[r, 0], [r * k, t * 0.4], [r * k, t], [r, t]], seg, PLAIN, 1.6, capC, Math.PI / seg); const n = r > 1.4 ? seg : 0; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * 6.283; spire(B, x + Math.cos(a) * r * 1.02, h, z + Math.sin(a) * r * 1.02, r * 0.11, cap * 0.34, capC, 5); }
    B.lathe(x, h, z, [[r * 0.8, 0], [r * 0.8, cap * 0.14], [r * 0.9, cap * 0.16], [r * 0.72, cap * 0.3], [r * 0.34, cap * 0.66], [0.07, cap], [0.05, cap * 1.25], [0, cap * 1.26]], seg, PLAIN, 1.6, capC); };

  // Gateway of India: arch cut straight through the basalt, four turrets from the mapped parts
  { const b = by('gateway'); if (b) root.addSolid((B) => {
    const f = frame(b), col = C(0xd4ab78), lit = C(0xe0bd8c), S = PLAIN, sd = 1.5, wide = f.L >= f.W, rot = f.rot + (wide ? 0 : Math.PI / 2), L = Math.max(f.L, f.W) * 0.94, W = Math.min(f.L, f.W) * 0.86, [cx, cz] = f.at(0.5, 0.5), c = Math.cos(rot), s = Math.sin(rot), P = (u, y, v) => [cx + u * c - v * s, y, cz + u * s + v * c];
    B.box(cx, 0.15, cz, L + 6, 0.5, W + 6, S, sd, col, rot);
    const arch = (u0, half, spring, top, y1) => { // solid front/back with an arched void, soffit included
      const N = 18, A = []; for (let i = 0; i <= N; i++) { const t = (i / N) * Math.PI; A.push([u0 - Math.cos(t) * half, spring + Math.pow(Math.sin(t), 0.85) * (top - spring)]); }
      for (const sg of [1, -1]) { const v = (sg * W) / 2; for (let i = 0; i < N; i++) { const [a, ya] = A[i], [d, yd] = A[i + 1], q = [P(a, ya, v), P(d, yd, v), P(d, y1, v), P(a, y1, v)]; B.face(sg > 0 ? q : q.reverse(), S, sd, col); } }
      const path = [[u0 - half, 0.6], ...A, [u0 + half, 0.6]]; for (let i = 0; i + 1 < path.length; i++) { const [a, ya] = path[i], [d, yd] = path[i + 1]; B.face([P(a, ya, W / 2), P(a, ya, -W / 2), P(d, yd, -W / 2), P(d, yd, W / 2)], S, sd, lit); }
    };
    const m = L * 0.17, sm = L * 0.065, H = 20; arch(0, m, 9, 15.2, H); for (const k of [-1, 1]) arch(k * L * 0.325, sm, 6.4, 9.4, H);
    const piers = [[-L / 2, -L * 0.325 - sm], [-L * 0.325 + sm, -m], [m, L * 0.325 - sm], [L * 0.325 + sm, L / 2]]; for (const [a, d] of piers) { const [x, , z] = P((a + d) / 2, 0, 0); B.box(x, 0.6, z, d - a, H - 0.6, W, S, sd, col, rot); }
    for (const [y, d, h] of [[4.4, 0.35, 0.5], [16.2, 0.5, 0.5], [H - 0.3, 0.9, 0.6], [H + 0.3, 0.3, 1.1]]) for (const sg of [-1, 1]) { const [x, , z] = P(0, 0, sg * (W / 2)); if (y > 15) B.box(x, y, z, L + d, h, d * 2, S, sd, lit, rot); }
    B.box(cx, H, cz, L, 0.5, W, S, sd, col, rot); B.box(cx, H + 0.5, cz, L * 0.37, 1.5, W * 0.92, S, sd, lit, rot); for (let i = 0; i < 9; i++) for (const sg of [-1, 1]) { const [x, , z] = P(L * 0.37 * (i / 8 - 0.5), 0, sg * W * 0.45); B.box(x, H + 2, z, 0.7, 0.7, 0.35, S, sd, lit, rot); }
    for (const u of [-0.19, 0.19]) for (const v of [-0.46, 0.46]) { const [x, , z] = P(L * u, 0, W * v); B.lathe(x, 0.6, z, [[1.25, 0], [1.25, 2], [1.02, 2.2], [1.02, 18.6], [1.35, 19], [1.35, 19.6], [1.05, 19.8], [1.05, 23.4], [1.4, 23.7], [1.4, 24.1]], 12, S, sd, lit); dome(B, x, 24.6, z, 1.15, 2.2, lit, S, sd, 12); }
    dome(B, cx, H + 2, cz, W * 0.36, 5, lit, S, sd); for (const k of [-1, 1]) { const [x, , z] = P(k * L * 0.33, 0, 0); dome(B, x, H + 0.6, z, W * 0.22, 2.6, lit, S, sd); }
  }, ...frame(b).at(0.5, 0.5)); }

  // Taj Mahal Palace: big red central dome, corner cupolas, red gables
  { const b = by('taj'); if (b) { const f = frame(b); root.addSolid((B) => {
    const red = C(0xa5432f), pale = C(0xdccbb0), [x, z] = f.at(0.5, 0.5);
    B.prism(x, z, 9.2, 12, b.h - 0.9, b.h + 7.6, GO, 0.21, pale, 0, 1); B.lathe(x, b.h + 7, z, [[9, 0], [10, 0.4], [10, 0.9], [9, 1]], 24, PLAIN, 1.4, pale); dome(B, x, b.h + 7.8, z, 9, 13, red, PLAIN, 0.5, 32); B.lathe(x, b.h + 20.6, z, [[1.5, 0], [1.5, 2.2], [1.8, 2.4], [0.8, 4], [0.1, 6], [0, 6.1]], 10, PLAIN, 1.4, pale);
    for (const [s, t] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const [X, Z] = f.corner(s, t); B.lathe(X, 0, Z, [[3.4, 0], [3.4, b.h + 2], [3.9, b.h + 2.4], [3.9, b.h + 3], [3, b.h + 3.2], [3, b.h + 6], [3.6, b.h + 6.4]], 12, PLAIN, 1.4, pale); dome(B, X, b.h + 6.4, Z, 3.1, 4.6, red, PLAIN, 0.5, 16); }
    for (let i = 1; i < 8; i++) if (i !== 4) for (const t of [0.05, 0.95]) { const [X, Z] = f.at(i / 8, t); B.box(X, b.h - 0.9, Z, 4, 2.6, 3, PLAIN, 1.4, pale, f.rot); spire(B, X, b.h + 1.7, Z, 2.1, 3.6, red, 4); }
  }, ...f.at(0.5, 0.5)); } }

  // CSMT: octagonal ribbed dome over the clock gable, long arcaded wings, end pavilions with spires
  { const b = by('csmt'); if (b) { const f = frame(b); root.addSolid((B) => {
    const sand = C(0xd6a066), pale = C(0xdccbaa), slate = C(0x9c5a44), h = b.h, side = [0.1, 0.9].map((t) => f.at(0.5, t)), west = side[0][0] < side[1][0], out = west ? 0.1 : 0.9, [x, z] = f.at(0.5, out), R = 8.6, rot = f.rot, c = Math.cos(rot), s = Math.sin(rot), sg = west ? -1 : 1, nx = -s * sg, nz = c * sg;
    B.prism(x, z, R * 1.414, 4, 0, h + 9, GO, 0.21, sand, rot, 5); B.box(x, h + 8.6, z, R * 2.1, 0.9, R * 2.1, PLAIN, 1.6, pale, rot);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) tower(B, x + (u * c - v * s) * R, z + (u * s + v * c) * R, 1.35, h + 13, 6.5, sand, pale);
    for (const e of [1, -1]) { const gx = x + nx * R * 1.01 * e, gz = z + nz * R * 1.01 * e, W = 5.4, P = (u, y, d) => [gx + c * u + nx * d * e, y, gz + s * u + nz * d * e], q = [P(-W, h + 6, 0.5), P(W, h + 6, 0.5), P(0, h + 14.5, 0.5)]; B.face([q[0], q[1], q[2], q[2]], PLAIN, 1.6, pale); B.face([q[1], q[0], q[2], q[2]], PLAIN, 1.6, pale); const F = Math.atan2(nz * e, nx * e); B.box(gx + nx * 0.62 * e, h + 5.6, gz + nz * 0.62 * e, 0.14, 4, 4, PLAIN, 1.6, pale, F); B.box(gx + nx * 0.72 * e, h + 6, gz + nz * 0.72 * e, 0.1, 3.2, 3.2, TANK, 0, C(0xf4ecd6), F); for (const [an, l] of [[1.1, 1.3], [2.8, 0.9]]) B.box(gx + nx * 0.8 * e + c * Math.cos(an) * l * 0.45, h + 7.5 + Math.sin(an) * l * 0.4, gz + nz * 0.8 * e + s * Math.cos(an) * l * 0.45, 0.06, 0.22, l, TANK, 0, C(0x111111), F); }
    B.prism(x, z, 7.7, 8, h + 9.4, h + 19.6, GO, 0.21, sand, 0, 2); B.lathe(x, h + 19.4, z, [[7.6, 0], [8.5, 0.5], [8.5, 1.1], [7.4, 1.2]], 8, PLAIN, 1.6, pale, Math.PI / 8); for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * 6.283; spire(B, x + Math.cos(a) * 8, h + 17.6, z + Math.sin(a) * 8, 0.62, 7, pale); }
    dome(B, x, h + 20.4, z, 6.9, 10.5, pale, PLAIN, 1.6, 16); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; for (let k = 0; k < 7; k++) { const t = k / 7, r = 6.9 * Math.cos(t * 1.35) + 0.12; B.box(x + Math.cos(a) * r, h + 20.6 + Math.sin(t * 1.4) * 10, z + Math.sin(a) * r, 0.4, 1.7, 0.4, PLAIN, 1.6, sand, a); } } B.lathe(x, h + 31, z, [[1, 0], [1.1, 1.1], [0.5, 1.5], [0.42, 3.4], [0.62, 3.8], [0.2, 5], [0, 5.2]], 8, PLAIN, 1.6, pale);
    for (const u of [0.03, 0.97]) { const [X, Z] = f.at(u, out); B.prism(X, Z, 7.6, 4, 0, h + 7, GO, 0.21, sand, rot, 4); B.box(X, h + 6.6, Z, 11.4, 0.8, 11.4, PLAIN, 1.6, pale, rot); B.lathe(X, h + 7.4, Z, [[6.6, 0], [2.2, 7.5], [0.1, 10.4], [0, 10.6]], 4, PLAIN, 0.5, slate, rot + Math.PI / 4); for (const [a, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) tower(B, X + (a * c - d * s) * 5.4, Z + (a * s + d * c) * 5.4, 0.85, h + 9, 5, sand, pale); }
    for (const u of [0.26, 0.74]) { const [X, Z] = f.at(u, out); B.prism(X, Z, 4.4, 8, h - 1, h + 5, GO, 0.21, sand, 0, 1); dome(B, X, h + 5, Z, 4.1, 5.6, pale, PLAIN, 1.6, 16); }
  }, ...f.at(0.5, 0.5)); } }

  // BMC headquarters, museum, Western Railway HQ, GPO: one dome each, in the right material
  for (const [lm, r, dh, col, drum, small] of [['bmc', 6, 12, 0xd8c8a8, 14, 2.4], ['museum', 10, 12, 0xe8e2d4, 7, 2.2], ['wrhq', 6.5, 10, 0xd9d2c4, 9, 2], ['gpo', 9, 9, 0xb9a98c, 7, 2.6]]) { const b = by(lm); if (!b) continue; const f = frame(b); root.addSolid((B) => { const pc = C(0xb89468), [x, z] = f.at(0.5, 0.5); B.prism(x, z, r, 12, b.h - 1, b.h + drum, GO, 0.21, pc, 0, 1); B.lathe(x, b.h + drum - 0.6, z, [[r, 0], [r * 1.14, 0.4], [r * 1.14, 1], [r, 1]], 24, PLAIN, 1.6, pc); dome(B, x, b.h + drum, z, r, dh, C(col), PLAIN, 1.4, 24); for (const [s, t] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const [X, Z] = f.corner(s, t); tower(B, X, Z, small, b.h + 5, 5, pc, C(col)); } }, ...f.at(0.5, 0.5)); }

  // Town Hall: portico of columns and a wide flight of steps
  { const b = by('townhall'); if (b) { const f = frame(b), side = [f.at(0.5, 0), f.at(0.5, 1)], t = side[0][0] < side[1][0] ? 0 : 1; root.addSolid((B) => { const w = C(0xe9e0cc), sg = t ? 1 : -1, nx = -f.ax[1] * sg, nz = f.ax[0] * sg, [x, z] = f.at(0.5, t); for (let i = 0; i < 12; i++) B.box(x + nx * (3.5 + i * 0.55), 0.15, z + nz * (3.5 + i * 0.55), 34, 3.2 - i * 0.26, 0.6, PLAIN, 0.4, w, f.rot); B.box(x + nx * 1.8, 0.15, z + nz * 1.8, 34, 3.3, 3.8, PLAIN, 0.4, w, f.rot); for (let i = 0; i < 10; i++) { const u = (i / 9 - 0.5) * 32; B.lathe(x + nx * 2.8 + f.ax[0] * u, 3.4, z + nz * 2.8 + f.ax[1] * u, [[0.85, 0], [0.85, 0.4], [0.66, 0.6], [0.56, 9], [0.8, 9.3], [0.8, 9.8]], 12, PLAIN, 0.4, w); } B.box(x + nx * 2, 13.2, z + nz * 2, 35, 1.5, 4.6, PLAIN, 0.4, w, f.rot); }, ...f.at(0.5, 0.5)); } }

  // Rajabai clock tower, stepping from square base to octagonal lantern
  { const [x, z] = [(72.83 - city.origin.lon) * 105300, -(18.92975 - city.origin.lat) * 110650]; root.addSolid((B) => { const s = C(0xc2a074), p = C(0xdcc8a0), rot = 0.06; B.box(x, 0, z, 11, 21, 11, PLAIN, 1.6, s, rot); for (const [y, w, h] of [[21, 12, 0.8], [21.8, 9.6, 20], [41.8, 10.8, 0.9], [42.7, 9, 9.5], [52.2, 10.4, 0.8]]) B.box(x, y, z, w, h, w, PLAIN, 1.6, y > 41 ? p : s, rot); for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { spire(B, x + u * 5, 21.8, z + v * 5, 1, 7, p); spire(B, x + u * 4.6, 53, z + v * 4.6, 0.9, 7, p); }
    for (let i = 0; i < 4; i++) { const a = rot + (i * Math.PI) / 2, cx = x + Math.cos(a) * 4.62, cz = z + Math.sin(a) * 4.62; B.box(cx, 45, cz, 0.12, 4.4, 4.4, TANK, 0, C(0xf6eeda), a); for (const [an, l] of [[0.6, 1.8], [2.3, 1.3]]) B.box(cx + Math.cos(a) * 0.1 - Math.sin(a) * Math.cos(an) * l * 0.4, 47.1 + Math.sin(an) * l * 0.4 - 0.1, cz + Math.sin(a) * 0.1 + Math.cos(a) * Math.cos(an) * l * 0.4, 0.06, 0.24, l, TANK, 0, C(0x111111), a); }
    B.lathe(x, 53, z, [[4.6, 0], [4.6, 1], [3.9, 1.2], [3.9, 12.5], [4.7, 13], [4.7, 13.6]], 8, PLAIN, 1.6, p); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; spire(B, x + Math.cos(a) * 4.3, 66, z + Math.sin(a) * 4.3, 0.55, 4.6, p); } spire(B, x, 66.6, z, 3.7, 16, s, 8); }, x, z); }

  // Flora Fountain and the roundabout basin
  { const [x, z] = city.places.flora; root.addSolid((B) => { const w = C(0xe8e0d0); B.lathe(x, 0, z, [[6.4, 0], [6.4, 0.8], [6, 0.9], [6, 0.5], [2.6, 0.5], [2.4, 2.2], [1.5, 2.5], [1.2, 4], [2.6, 4.5], [2.7, 4.8], [0.9, 4.9], [0.7, 6.4], [0.95, 6.8], [0.4, 7.2], [0.5, 8.4], [0.28, 9], [0.3, 9.4], [0, 9.6]], 20, PLAIN, 0.4, w); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.78; B.lathe(x + Math.cos(a) * 3.8, 0.5, z + Math.sin(a) * 3.8, [[0.7, 0], [0.6, 1.2], [0.3, 1.6], [0.42, 2.3], [0.2, 2.9], [0, 3.1]], 10, PLAIN, 0.4, w); } }, x, z); }

  // Wankhede and Brabourne floodlights
  for (const [px, pz, R] of [[...city.places.wankhede, 105], [-407, -309, 92]]) for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.78, x = px + Math.cos(a) * R, z = pz + Math.sin(a) * R; root.addSolid((B) => { const g = C(0x9aa0a4); B.lathe(x, 0, z, [[0.8, 0], [0.45, 44], [0.4, 46]], 8, TANK, 0, g); B.box(x, 45, z, 7, 5, 0.6, TANK, 0, C(0xf4f4ee), Math.atan2(pz - z, px - x) + 1.571); }, x, z); }
}
