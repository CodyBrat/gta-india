// Compiles raw OpenStreetMap data into compact, game-ready geometry.
// Input:  data/raw/osm.json   Output: public/map/city.json + public/map/mask.bin, which tools/pack.mjs then compresses to .z (run it next)
// World space: metres, x = east, z = south, origin at ORIGIN.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const osm = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/osm.json'), 'utf8'));
const ORIGIN = { lat: 18.9295, lon: 72.829 };
const BBOX = { s: 18.9134, w: 72.8166, n: 18.9452, e: 72.8412 };
const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180), KZ = 110650;
const proj = (n) => [(n.lon - ORIGIN.lon) * KX, -(n.lat - ORIGIN.lat) * KZ];
const TILE = 256, S = 100; // clipper works in integer centimetres

const N = new Map(), W = new Map(), R = [];
for (const e of osm.elements) {
  // Overpass repeats members of relations without tags: never let the bare copy replace the tagged one
  if (e.type === 'node') { if (!N.get(e.id)?.tags) N.set(e.id, Object.assign(e, { p: proj(e) })); }
  else if (e.type === 'way') { if (!W.get(e.id)?.tags) W.set(e.id, e); }
  else R.push(e);
}
const pts = (w) => w.nodes.map((id) => N.get(id)).filter(Boolean).map((n) => n.p);
const [x0, z0] = proj({ lat: BBOX.n, lon: BBOX.w }), [x1, z1] = proj({ lat: BBOX.s, lon: BBOX.e });
const inB = (p, m = 0) => p[0] > x0 - m && p[0] < x1 + m && p[1] > z0 - m && p[1] < z1 + m;

// deterministic randomness so every build of the city is identical
const hash = (n) => { let h = (n ^ 0x9e3779b9) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------- clipper helpers ----------
const C = ClipperLib, { ctUnion, ctIntersection, ctDifference } = C.ClipType;
const toC = (ring) => ring.map((p) => ({ X: Math.round(p[0] * S), Y: Math.round(p[1] * S) }));
const NZ = C.PolyFillType.pftNonZero;
const pos = (p) => { if (!C.Clipper.Orientation(p)) p.reverse(); return p; };
function op(type, a, b = []) {
  const c = new C.Clipper(), out = [];
  if (a.length) c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(type, out, NZ, NZ);
  return out;
}
const union = (a) => op(ctUnion, a), diff = (a, b) => op(ctDifference, a, b), inter = (a, b) => op(ctIntersection, a, b);
function offset(paths, d, open = false) {
  const co = new C.ClipperOffset(2, 12), out = [];
  co.AddPaths(paths, C.JoinType.jtRound, open ? C.EndType.etOpenRound : C.EndType.etClosedPolygon);
  co.Execute(out, d * S);
  return out;
}
const clean = (a, d = 6) => C.Clipper.CleanPolygons(a, d).filter((p) => p.length > 2 && Math.abs(C.Clipper.Area(p)) > 2 * S * S);
const rect = (a, b, c, d) => [toC([[a, b], [c, b], [c, d], [a, d]])].map(pos);
const BOUNDS = rect(x0, z0, x1, z1);

// ---------- land from coastline ----------
const coast = [...W.values()].filter((w) => w.tags?.natural === 'coastline').map((w) => ({ id: w.id, p: pts(w) }));
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
let chains = coast.map((c) => c.p);
for (let merged = true; merged;) {
  merged = false;
  outer: for (let i = 0; i < chains.length; i++) for (let j = 0; j < chains.length; j++)
    if (i !== j && near(chains[i].at(-1), chains[j][0])) {
      chains[i] = chains[i].concat(chains[j].slice(1)); chains.splice(j, 1); merged = true; break outer;
    }
}
chains.sort((a, b) => b.length - a.length);
const closed = chains.filter((c) => near(c[0], c.at(-1))), open = chains.filter((c) => !near(c[0], c.at(-1)));
const west = open.find((c) => c[0][0] < 0 && c[0][1] < 0), east = open.find((c) => c !== west);
console.log('coast chains', chains.map((c) => c.length), 'west', west[0].map(Math.round), west.at(-1).map(Math.round), 'east', east[0].map(Math.round), east.at(-1).map(Math.round));
let LAND = inter([pos(toC([...west, ...east]))], BOUNDS);
if (closed.length) LAND = union(LAND.concat(closed.map((c) => pos(toC(c)))));
LAND = clean(LAND, 4);

// ---------- roads ----------
const RW = { motorway: 11, trunk: 11, primary: 10.5, secondary: 9.5, tertiary: 8, residential: 6.5, unclassified: 6.5, living_street: 5.5, service: 4.6, primary_link: 6.5, secondary_link: 6, tertiary_link: 5.5 };
const RANK = { primary: 4, trunk: 4, secondary: 3, tertiary: 2, primary_link: 3, secondary_link: 2, tertiary_link: 2, residential: 1, unclassified: 1, living_street: 1, service: 0 };
const roads = [];
for (const w of W.values()) {
  const t = w.tags; if (!t?.highway || !(t.highway in RW) || t.highway.startsWith('motorway')) continue;
  if (t.bridge || t.tunnel || t.area === 'yes' || (t.layer && t.layer !== '0' && t.highway === 'service')) continue;
  const lanes = parseInt(t.lanes) || 0, oneway = t.oneway === 'yes' || t.junction === 'roundabout';
  let width = RW[t.highway]; if (lanes) width = Math.max(width, lanes * 3.3 + 0.6);
  if (oneway && !lanes && width > 8.5) width = 8.5;
  roads.push({ id: w.id, k: t.highway, rank: RANK[t.highway], name: t['name:en'] || t.name || '', nodes: w.nodes.filter((n) => N.has(n)), width, lanes, oneway });
}
const ribbons = roads.map((r) => offset([toC(r.nodes.map((n) => N.get(n).p))], r.width / 2, true)).flat();
const pedAreas = [...W.values()].filter((w) => w.tags?.highway === 'pedestrian' && near(pts(w)[0], pts(w).at(-1))).map((w) => pos(toC(pts(w))));
let ROADS = clean(inter(diff(union(ribbons), pedAreas), LAND));
// close slivers between near-parallel carriageways and round off junction corners
ROADS = clean(inter(offset(offset(ROADS, 1.6), -1.6), LAND));

// ---------- areas ----------
function areas(test) {
  const out = [];
  for (const w of W.values()) if (w.tags && test(w.tags) && w.nodes.length > 3 && near(pts(w)[0], pts(w).at(-1))) out.push(pos(toC(pts(w))));
  for (const r of R) if (r.tags && test(r.tags)) {
    const o = ringsOf(r, 'outer').map((p) => pos(toC(p))), i = ringsOf(r, 'inner').map((p) => pos(toC(p)));
    out.push(...(i.length ? diff(o, i) : o));
  }
  return union(out);
}
function ringsOf(rel, role) {
  const segs = rel.members.filter((m) => m.type === 'way' && (m.role || 'outer') === role && W.has(m.ref)).map((m) => pts(W.get(m.ref)));
  const rings = [];
  while (segs.length) {
    let cur = segs.shift().slice();
    for (let go = true; go && !near(cur[0], cur.at(-1));) {
      go = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (near(cur.at(-1), s[0])) cur = cur.concat(s.slice(1)); else if (near(cur.at(-1), s.at(-1))) cur = cur.concat(s.slice().reverse().slice(1)); else continue;
        segs.splice(i, 1); go = true; break;
      }
    }
    if (cur.length > 3) rings.push(cur);
  }
  return rings;
}
const rails = [...W.values()].filter((w) => w.tags?.railway === 'rail' && !w.tags.tunnel);
const railBed = offset(rails.map((w) => toC(pts(w))), 2.6, true);
const PARK = areas((t) => ['park', 'garden', 'recreation_ground'].includes(t.leisure) || ['grass', 'recreation_ground', 'cemetery'].includes(t.landuse) || /maidan$/i.test(t.name || ''));
const PITCH = areas((t) => t.leisure === 'pitch' || t.leisure === 'playground');
const BEACH = areas((t) => t.natural === 'beach' || t.natural === 'sand');
const POOL = areas((t) => t.leisure === 'swimming_pool' || t.natural === 'water');
const L = {};
const base = diff(LAND, ROADS);
L.road = ROADS;
L.water = inter(POOL, base);
L.rail = diff(inter(union(railBed), base), L.water);
const smallPitch = PITCH.filter((p) => Math.abs(C.Clipper.Area(p)) / S / S < 900);
const bigPitch = PITCH.filter((p) => Math.abs(C.Clipper.Area(p)) / S / S >= 900);
L.sand = diff(inter(union(smallPitch.concat(BEACH)), base), L.rail.concat(L.water));
L.grass = diff(inter(union(PARK.concat(bigPitch)), base), L.rail.concat(L.water, L.sand));
let rest = diff(base, L.rail.concat(L.water, L.sand, L.grass));
const westLine = west.filter((p) => p[1] < 330 && p[1] > z0 - 50);
L.promenade = inter(rest, union(offset([toC(westLine)], 17, true).concat(pedAreas)));
rest = diff(rest, L.promenade);
const mainRibbon = roads.filter((r) => r.rank >= 1).map((r) => offset([toC(r.nodes.map((n) => N.get(n).p))], r.width / 2 + 3.2, true)).flat();
L.paving = inter(rest, union(mainRibbon));
L.concrete = diff(rest, L.paving);
for (const k in L) if (k !== 'road') L[k] = clean(L[k], 2);

// ---------- raster mask (1 m): surface lookup for physics, props and AI ----------
const MW = Math.ceil(x1 - x0), MH = Math.ceil(z1 - z0), mask = new Uint8Array(MW * MH);
function raster(paths, v, buf = mask) {
  const edges = [];
  for (const p of paths) for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    if (a.Y !== b.Y) edges.push([a.X / S - x0, a.Y / S - z0, b.X / S - x0, b.Y / S - z0]);
  }
  const rows = Array.from({ length: MH }, () => []);
  for (const [ax, ay, bx, by] of edges) {
    const lo = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5)), hi = Math.min(MH - 1, Math.floor(Math.max(ay, by) - 0.5));
    for (let y = lo; y <= hi; y++) { const t = (y + 0.5 - ay) / (by - ay); if (t >= 0 && t < 1) rows[y].push(ax + (bx - ax) * t); }
  }
  rows.forEach((xs, y) => {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.round(xs[i])); x < Math.min(MW, Math.round(xs[i + 1])); x++) buf[y * MW + x] = v;
  });
}
const CODE = { road: 1, paving: 2, concrete: 3, grass: 4, sand: 5, rail: 6, promenade: 7, water: 0 };
for (const k in CODE) if (CODE[k]) raster(L[k], CODE[k]);

// ---------- buildings ----------
const OVERRIDE = { // heights from published figures where OSM has none; lm = landmark builder used by the game
  28845634: { h: 26, lm: 'gateway' }, 28846517: { h: 28, s: 'gothic', lm: 'taj' }, 107441516: { h: 24, s: 'gothic', lm: 'csmt' }, 28847038: { h: 118, s: 'modern' },
  356173966: { h: 105, s: 'modern' }, 753875937: { h: 45, s: 'modern' }, 753875938: { h: 117, s: 'modern' }, 28846534: { h: 38, s: 'modern' },
  107602112: { h: 26, s: 'gothic', lm: 'wrhq' }, 107602114: { h: 32, s: 'modern' }, 50880513: { h: 17, s: 'neo', lm: 'townhall' }, 42942995: { h: 26, s: 'gothic', lm: 'gpo' },
  207280998: { h: 27, s: 'gothic', lm: 'bmc' }, 206808196: { h: 20, s: 'gothic', lm: 'museum' }, 158253023: { h: 14, s: 'neo', lm: 'cathedral' }, 54224655: { h: 21, s: 'deco' },
  130535596: { h: 32, s: 'modern' }, 42376828: { h: 30, s: 'neo' }, 54929165: { h: 32, s: 'deco' },
};
const areaOf = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const centroid = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; };
const distTo = (line, p) => { let d = 1e9; for (let i = 0; i + 1 < line.length; i++) { const a = line[i], b = line[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / (vx * vx + vz * vz || 1))); d = Math.min(d, Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vz * t)); } return d; };
const lonX = (lon) => (lon - ORIGIN.lon) * KX, latZ = (lat) => -(lat - ORIGIN.lat) * KZ;

const buildings = [];
function addBuilding(id, tags, outer, holes = []) {
  if (near(outer[0], outer.at(-1))) outer = outer.slice(0, -1);
  const cl = C.Clipper.CleanPolygon(pos(toC(outer)), 12); if (cl.length < 3) return;
  let ring = cl.map((p) => [p.X / S, p.Y / S]);
  const c = centroid(ring), A = areaOf(ring); if (!inB(c, -4) || A < 9) return;
  const mi = Math.floor(c[1] - z0) * MW + Math.floor(c[0] - x0);
  const u = hash(id), u2 = hash(id + 7), o = OVERRIDE[id] || {};
  const kind = tags.building || 'part', lv = parseFloat(tags['building:levels']);
  const dSea = distTo(westLine, c), [cx, cz] = c;
  const nariman = cx < lonX(72.8245) && cz > latZ(18.9297) && cz < latZ(18.9235);
  const cuffe = cx < lonX(72.8222) && cz >= latZ(18.9215);
  const fort = cx > lonX(72.8293) && cz < latZ(18.9262) && cz > latZ(18.9425);
  let s;
  if (kind === 'roof' || tags['building:part'] === 'roof') s = 'canopy';
  else if (nariman || cuffe) s = 'modern';
  else if ((dSea < 190 && cz < latZ(18.929)) || (cx > lonX(72.8238) && cx < lonX(72.8287) && cz < latZ(18.9255))) s = 'deco';
  else if (fort) s = u2 < 0.34 ? 'gothic' : u2 < 0.52 ? 'neo' : u2 < 0.88 ? 'colonial' : 'modern';
  else s = u2 < 0.62 ? 'colonial' : u2 < 0.86 ? 'deco' : 'modern';
  let h = parseFloat(tags.height);
  if (!(h > 0)) h = lv > 0 ? lv * 3.4 + 1 : 0;
  if (!h) {
    if (A < 45) h = 3.4 + u * 3;
    else if (A < 110) h = 6.5 + Math.floor(u * 3) * 3.3;
    else if (nariman && A > 350) h = 42 + Math.floor(u * 9) * 3.4;
    else if (cuffe && A > 250) h = 48 + Math.floor(u * 14) * 3.4;
    else if (s === 'deco') h = 17 + Math.floor(u * 3) * 3.4;
    else if (fort) h = 13.8 + Math.floor(u * 4) * 3.5;
    else h = 10.4 + Math.floor(u * 4) * 3.4;
    if (s === 'canopy') h = 5;
  }
  if (o.h) h = o.h; if (o.s) s = o.s;
  if (/stadium/i.test(tags.name || '') || kind === 'stadium') { s = 'canopy'; h = Math.max(h, 14); }
  buildings.push({ id, r: ring, holes: holes.map((q) => (near(q[0], q.at(-1)) ? q.slice(0, -1) : q)).filter((q) => areaOf(q) > 12), h, s, u, a: A, n: tags['name:en'] || tags.name || '', lm: o.lm, shop: tags.shop || tags.building === 'retail' ? 1 : 0, c, onRoad: mask[mi] === 1 });
}
for (const w of W.values()) if (w.tags && (w.tags.building || OVERRIDE[w.id]) && w.tags.building !== 'construction' && w.nodes.length > 3) addBuilding(w.id, w.tags, pts(w));
for (const r of R) if (r.tags?.building) { const inn = ringsOf(r, 'inner'); ringsOf(r, 'outer').forEach((o, i) => addBuilding(r.id + i, r.tags, o, i ? [] : inn)); }
for (const w of W.values()) { // tall tower parts sit on top of their podium footprints
  const t = w.tags; if (t?.['building:part'] && !t.building && !OVERRIDE[w.id] && parseFloat(t['building:levels']) >= 10) addBuilding(w.id, t, pts(w));
}
const gatewayParts = [...W.values()].filter((w) => w.id >= 434893308 && w.id <= 434894536 && w.tags?.['building:part']).map((w) => ({ r: pts(w).slice(0, -1).map((p) => p.map((v) => +v.toFixed(2))), h: +w.tags.height, m: +(w.tags.min_height || 0), s: w.tags['roof:shape'] || '' }));

const solid = new Uint8Array(MW * MH);
for (const b of buildings) if (b.s !== 'canopy') { raster([toC(b.r), ...b.holes.map(toC)], 1, solid); }

// ---------- road graph ----------
const use = new Map(), adj = new Map();
for (const r of roads) r.nodes.forEach((n, i) => { use.set(n, (use.get(n) || 0) + (i && i < r.nodes.length - 1 ? 2 : 1)); (adj.get(n) || adj.set(n, []).get(n)).push(r); });
const signals = new Set([...N.values()].filter((n) => n.tags?.highway === 'traffic_signals').map((n) => n.id));
const gNodes = [], gIdx = new Map(), edges = [];
const gn = (id) => { if (!gIdx.has(id)) { gIdx.set(id, gNodes.length); const p = N.get(id).p; gNodes.push([+p[0].toFixed(2), +p[1].toFixed(2), 0]); } return gIdx.get(id); };
for (const r of roads) {
  let cur = [r.nodes[0]];
  for (let i = 1; i < r.nodes.length; i++) {
    cur.push(r.nodes[i]);
    if (i === r.nodes.length - 1 || use.get(r.nodes[i]) >= 3) {
      const P = cur.map((n) => N.get(n).p);
      if (P.some((p) => inB(p, 0))) {
        const a = gn(cur[0]), b = gn(cur.at(-1));
        edges.push({ a, b, p: P.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]), w: +r.width.toFixed(1), l: r.lanes, o: r.oneway ? 1 : 0, k: r.rank, n: r.name, sg: cur.some((n) => signals.has(n)) ? 1 : 0, ids: cur });
      }
      cur = [r.nodes[i]];
    }
  }
}
const deg = new Uint16Array(gNodes.length), maxW = new Float32Array(gNodes.length);
for (const e of edges) { deg[e.a]++; deg[e.b]++; maxW[e.a] = Math.max(maxW[e.a], e.w); maxW[e.b] = Math.max(maxW[e.b], e.w); }
for (const e of edges) if (e.sg) { // signal nodes sit slightly before the junction: hand them to the nearest real junction
  for (const id of e.ids) if (signals.has(id)) { const p = N.get(id).p; for (const g of [e.a, e.b]) if (deg[g] >= 3 && Math.hypot(gNodes[g][0] - p[0], gNodes[g][1] - p[1]) < 28) gNodes[g][2] = 1; }
}

// ---------- lane markings ----------
const marks = []; // x, z, dirX, dirZ, length, width, type (0 white, 1 yellow)
const quads = (P, off, w, t, dash, gap) => {
  let carry = 0, on = true, left = dash || 1e9;
  for (let i = 0; i + 1 < P.length; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1]; let len = Math.hypot(bx - ax, bz - az); if (len < 0.05) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len; let s = 0;
    while (s < len) { const st = Math.min(left, len - s); if (on && st > 0.2) marks.push([ax + dx * s - dz * off, az + dz * s + dx * off, dx, dz, st, w, t]); s += st; left -= st; if (left <= 1e-6) { on = !on; left = on ? dash : gap; } }
  }
};
function trim(P, a, b) {
  P = P.map((p) => p.slice());
  for (const [end, d0] of [[0, a], [1, b]]) {
    if (end) P.reverse(); let d = d0;
    while (P.length > 1 && d > 0) { const l = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]); if (l <= d) { P.shift(); d -= l; } else { const t = d / l; P[0] = [P[0][0] + (P[1][0] - P[0][0]) * t, P[0][1] + (P[1][1] - P[0][1]) * t]; d = 0; } }
    if (end) P.reverse();
  }
  return P;
}
const lenOf = (P) => { let l = 0; for (let i = 0; i + 1 < P.length; i++) l += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); return l; };
const zebra = [];
for (const e of edges) {
  const ta = deg[e.a] >= 3 ? maxW[e.a] / 2 + 1.5 : 0, tb = deg[e.b] >= 3 ? maxW[e.b] / 2 + 1.5 : 0;
  if (e.k < 1 || lenOf(e.p) < ta + tb + 8) continue;
  const sa = gNodes[e.a][2] && deg[e.a] >= 3 && e.k >= 2, sb = gNodes[e.b][2] && deg[e.b] >= 3 && e.k >= 2;
  const P = trim(e.p, ta + (sa ? 6 : 0), tb + (sb ? 6 : 0)); if (P.length < 2) continue;
  const n = e.l || Math.max(1, Math.round(e.w / 3.6));
  if (e.k >= 2) {
    if (e.o) for (let i = 1; i < n; i++) quads(P, (i / n - 0.5) * (e.w - 0.6), 0.14, 0, 3, 4.5);
    else { quads(P, 0.13, 0.12, 1); quads(P, -0.13, 0.12, 1); if (n >= 4) for (const s of [-1, 1]) quads(P, s * e.w * 0.25, 0.14, 0, 3, 4.5); }
    if (e.k >= 3) for (const s of [-1, 1]) quads(P, s * (e.w / 2 - 0.35), 0.12, e.o ? 0 : 0);
  } else quads(P, 0, 0.1, 0, 2, 4);
  for (const [sg, rev, t] of [[sa, 0, ta], [sb, 1, tb]]) if (sg) {
    const Q = trim(rev ? e.p.slice().reverse() : e.p, t + 0.4, 0); if (Q.length < 2) continue;
    const l = Math.hypot(Q[1][0] - Q[0][0], Q[1][1] - Q[0][1]) || 1, dx = (Q[1][0] - Q[0][0]) / l, dz = (Q[1][1] - Q[0][1]) / l;
    for (let o = -e.w / 2 + 0.5; o < e.w / 2 - 0.4; o += 1) marks.push([Q[0][0] - dz * o, Q[0][1] + dx * o, dx, dz, 3.2, 0.5, 0]);
    zebra.push([+(Q[0][0] + dx * 1.6).toFixed(1), +(Q[0][1] + dz * 1.6).toFixed(1), +dx.toFixed(3), +dz.toFixed(3), e.w]);
    const stop = 4.3; for (let o = -e.w / 2 + 0.2; o < (e.o ? e.w / 2 - 0.2 : 0); o += 1) marks.push([Q[0][0] + dx * stop - dz * (rev || !e.o ? o + 0.5 : o + 0.5), Q[0][1] + dz * stop + dx * (o + 0.5), dx, dz, 0.35, 1.02, 0]);
  }
}
const at = (buf, x, z) => { const i = Math.floor(x - x0), j = Math.floor(z - z0); return i < 0 || j < 0 || i >= MW || j >= MH ? 0 : buf[j * MW + i]; };

// ---------- street furniture ----------
const lamps = [], trees = [], clearOf = (list, x, z, d) => !list.some((t) => Math.abs(t[0] - x) < d && Math.abs(t[1] - z) < d);
const free = (x, z, r) => { for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) if (at(solid, x + a, z + b) || at(mask, x + a * 0.4, z + b * 0.4) <= 1) return false; return true; };
let seed = 1;
for (const e of edges) {
  if (e.k < 1) continue; const marine = /marine drive|netaji subhash/i.test(e.n); let s = 9;
  for (let i = 0; i + 1 < e.p.length; i++) {
    const [ax, az] = e.p[i], [bx, bz] = e.p[i + 1], l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l;
    for (; s < l; s += 11) for (const side of [-1, 1]) {
      const r = hash(++seed), o = side * (e.w / 2 + 0.9), x = ax + dx * s - dz * o, z = az + dz * s + dx * o;
      if (at(mask, x, z) <= 1 || at(solid, x, z)) continue;
      if (seed % 5 < 2 && clearOf(lamps, x, z, 21)) lamps.push([+x.toFixed(1), +z.toFixed(1), +(Math.atan2(dz * side, -dx * side)).toFixed(2) || 0, +(dz * side).toFixed(3), +(-dx * side).toFixed(3)]);
      else { const X = ax + dx * s - dz * (o + side * 0.6), Z = az + dz * s + dx * (o + side * 0.6); if (r < (marine ? 0.5 : e.k >= 2 ? 0.6 : 0.4) && free(X, Z, 1.6) && clearOf(trees, X, Z, marine ? 9 : 7.5) && clearOf(lamps, X, Z, 3)) trees.push([+X.toFixed(1), +Z.toFixed(1), marine || r < 0.05 ? 1 : 0, +(0.75 + hash(seed + 99) * 0.55).toFixed(2)]); }
    }
    s -= l;
  }
}
for (const n of N.values()) if (n.tags?.natural === 'tree' && inB(n.p) && clearOf(trees, n.p[0], n.p[1], 3) && at(mask, ...n.p) > 1) trees.push([+n.p[0].toFixed(1), +n.p[1].toFixed(1), /palm/i.test(JSON.stringify(n.tags)) ? 1 : 0, 1]);
for (const p of L.grass) { // tree belts around the maidans and gardens
  if (!C.Clipper.Orientation(p) || Math.abs(C.Clipper.Area(p)) / S / S < 500) continue;
  for (const q of offset([p], -4)) { let s = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], l = Math.hypot(b.X - a.X, b.Y - a.Y) / S; for (; s < l; s += 9) { const r = hash(++seed), x = (a.X + ((b.X - a.X) * s) / l) / S + (r - 0.5) * 3, z = (a.Y + ((b.Y - a.Y) * s) / l) / S + (hash(seed + 5) - 0.5) * 3; if (r < 0.72 && free(x, z, 1.5) && clearOf(trees, x, z, 6)) trees.push([+x.toFixed(1), +z.toFixed(1), r < 0.08 ? 1 : 0, +(0.85 + r * 0.6).toFixed(2)]); } s -= l; } }
}

// ---------- tiles ----------
const tiles = [];
const polyTree = (paths) => { const c = new C.Clipper(), t = new C.PolyTree(); c.AddPaths(paths, C.PolyType.ptSubject, true); c.Execute(ctUnion, t, NZ, NZ); return C.JS.PolyTreeToExPolygons(t); };
const i0 = Math.floor(x0 / TILE), i1 = Math.floor(x1 / TILE), j0 = Math.floor(z0 / TILE), j1 = Math.floor(z1 / TILE);
const kerbs = new Map(), key = (x, z) => Math.floor(x / TILE) + ',' + Math.floor(z / TILE);
const edgeNearLand = (x, z, nx, nz) => at(mask, x + nx * 1.4, z + nz * 1.4) > 1;
for (const p of ROADS) for (let i = 0; i < p.length; i++) {
  const a = p[i], b = p[(i + 1) % p.length], ax = a.X / S, az = a.Y / S, bx = b.X / S, bz = b.Y / S, l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue;
  const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = (bz - az) / l, nz = -(bx - ax) / l; // outward from the road
  if (!inB([mx, mz], -2)) continue;
  if (!edgeNearLand(mx, mz, nx, nz) && l > 2) continue;
  const k = key(mx, mz); (kerbs.get(k) || kerbs.set(k, []).get(k)).push([ax, az, bx, bz].map((v) => +v.toFixed(2)));
}
const LAYERS = ['road', 'paving', 'concrete', 'grass', 'sand', 'rail', 'promenade', 'water'];
let tri = 0;
for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
  const ox = i * TILE, oz = j * TILE, R4 = rect(ox, oz, ox + TILE, oz + TILE), t = { x: ox, z: oz, l: {} };
  for (const k of LAYERS) {
    const cut = inter(L[k], R4); if (!cut.length) continue;
    const V = [], I = [];
    for (const ex of polyTree(cut)) {
      const flat = [], holes = [], all = [ex.outer, ...ex.holes];
      all.forEach((ring, q) => { if (q) holes.push(flat.length / 2); for (const v of ring) flat.push(v.X - ox * S, v.Y - oz * S); });
      const b = V.length / 2; V.push(...flat); for (const q of earcut(flat, holes)) I.push(q + b);
    }
    if (I.length) { t.l[k] = { v: V, i: I }; tri += I.length / 3; }
  }
  t.k = kerbs.get(i + ',' + j) || []; t.m = [];
  if (Object.keys(t.l).length) tiles.push(t);
}
const tk = new Map(tiles.map((t) => [t.x / TILE + ',' + t.z / TILE, t]));
for (const m of marks) if (at(mask, m[0] + m[2] * m[4] / 2, m[1] + m[3] * m[4] / 2) === 1) tk.get(key(m[0], m[1]))?.m.push(m.map((v) => +v.toFixed(2)));

// ---------- output ----------
const f2 = (r) => r.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]);
const LMK = { gateway: 28845634, taj: 28846517, csmt: 107441516, bse: 28847038, flora: 54224946, wankhede: 402022935, asiatic: 50880513, regal: 54224655, leopold: 40387597, churchgate: 107602114, oberoi: 753875938, vidhan: 28846534, museum: 206808196, gpo: 42942995, express: 356173966, mantralaya: 130535596, horniman: 40743182 };
const places = Object.fromEntries(Object.entries(LMK).map(([k, id]) => [k, centroid(pts(W.get(id))).map((v) => +v.toFixed(1))]));
const hoods = [...N.values()].filter((n) => /suburb|neighbourhood/.test(n.tags?.place || '') && n.tags.name).map((n) => [n.tags['name:en'] || n.tags.name, ...n.p.map(Math.round)]);
const shops = [...N.values()].filter((n) => (n.tags?.shop || /restaurant|cafe|fast_food|bank/.test(n.tags?.amenity || '')) && inB(n.p)).length;
const coastOut = [west, east].map((c) => f2(c.filter((p) => inB(p, 300))));
for (const e of edges) delete e.ids;
const out = {
  credit: 'Map data © OpenStreetMap contributors, ODbL 1.0', timestamp: osm.osm3s.timestamp_osm_base, origin: ORIGIN, bounds: [x0, z0, x1, z1].map((v) => +v.toFixed(2)), mask: [MW, MH], tileSize: TILE,
  tiles, buildings: buildings.map((b) => ({ id: b.id, r: f2(b.r), ...(b.holes.length ? { o: b.holes.map(f2) } : {}), h: +b.h.toFixed(1), s: b.s, u: +b.u.toFixed(4), ...(b.n ? { n: b.n } : {}), ...(b.lm ? { lm: b.lm } : {}) })),
  gatewayParts, nodes: gNodes, edges, zebra, lamps, trees, coast: coastOut, places, hoods,
  rails: rails.map((w) => f2(pts(w).filter((p) => inB(p, 60)))).filter((r) => r.length > 1),
  busStops: [...N.values()].filter((n) => n.tags?.highway === 'bus_stop' && inB(n.p)).map((n) => [...n.p.map((v) => +v.toFixed(1)), n.tags['name:en'] || n.tags.name || '']),
  outline: { land: LAND.map((p) => p.map((v) => [v.X / S, v.Y / S])), grass: L.grass.map((p) => p.map((v) => [v.X / S, v.Y / S])) },
};
fs.mkdirSync(path.join(ROOT, 'public/map'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'public/map/city.json'), JSON.stringify(out));
fs.writeFileSync(path.join(ROOT, 'public/map/mask.bin'), mask);
const st = {}; for (const b of buildings) st[b.s] = (st[b.s] || 0) + 1;
console.log({ tiles: tiles.length, tri, buildings: buildings.length, onRoad: buildings.filter((b) => b.onRoad).length, st, edges: edges.length, nodes: gNodes.length, signals: gNodes.filter((n) => n[2]).length, marks: marks.length, lamps: lamps.length, trees: trees.length, gatewayParts: gatewayParts.length, shops, MB: (JSON.stringify(out).length / 1e6).toFixed(2) });

// ---------- preview SVG so the compiled map can be compared with the real one ----------
const col = { road: '#444', paving: '#c9b8a0', concrete: '#ddd6c8', grass: '#7fae5a', sand: '#d9a066', rail: '#8a7f78', promenade: '#e8b878', water: '#58b' };
const d = (ps) => ps.map((p) => 'M' + p.map((v) => (v.X / S).toFixed(1) + ' ' + (v.Y / S).toFixed(1)).join('L') + 'Z').join('');
const sc = { deco: '#f0c9a0', gothic: '#a8784a', modern: '#8fa6b8', colonial: '#c98f6a', neo: '#cfc3a0', canopy: '#bbb' };
fs.writeFileSync(path.join(ROOT, 'data/preview.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${x1 - x0} ${z1 - z0}" width="1300" height="${Math.round((1300 * (z1 - z0)) / (x1 - x0))}"><rect x="${x0}" y="${z0}" width="9999" height="9999" fill="#3b6f8f"/>${LAYERS.map((k) => `<path fill-rule="evenodd" fill="${col[k]}" d="${d(L[k])}"/>`).join('')}${Object.keys(sc).map((s) => `<path fill="${sc[s]}" stroke="#0004" stroke-width=".6" d="${d(buildings.filter((b) => b.s === s).map((b) => toC(b.r)))}"/>`).join('')}${trees.map((t) => `<circle cx="${t[0]}" cy="${t[1]}" r="2.4" fill="#275c26"/>`).join('')}</svg>`);
