// Packs PBR textures into arrays (one bind for the whole city) and bakes the world lookup map.
import * as THREE from 'three';
import { ctx } from './gfx.js';

export const LAYER = { asphalt: 0, paving: 1, concrete: 2, grass: 3, sand: 4, promenade: 5, plaster: 6, stone: 7, grime: 8 };
const img = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('texture ' + u)); i.src = u; });

export async function loadArrays() {
  const names = Object.keys(LAYER), out = {};
  await Promise.all([['color', 1024], ['normal', 1024], ['arm', 512]].map(async ([kind, size]) => {
    const imgs = await Promise.all(names.map((n) => img(`assets/tex/${n}_${kind}.jpg`)));
    const data = new Uint8Array(size * size * 4 * names.length), cv = new OffscreenCanvas(size, size), g = cv.getContext('2d', { willReadFrequently: true });
    imgs.forEach((im, i) => { g.drawImage(im, 0, 0, size, size); data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4); });
    if (kind === 'normal') await Promise.all(['asphalt', 'paving', 'promenade'].map(async (n) => { // height rides in the spare alpha channel
      const im = await img(`assets/tex/${n}_height.jpg`), c = new OffscreenCanvas(size, size).getContext('2d'); c.drawImage(im, 0, 0, size, size); const h = c.getImageData(0, 0, size, size).data, o = LAYER[n] * size * size * 4; let lo = 255, hi = 0; for (let i = 0; i < h.length; i += 4) { lo = Math.min(lo, h[i]); hi = Math.max(hi, h[i]); } for (let i = 0; i < h.length; i += 4) data[o + i + 3] = ((h[i] - lo) / (hi - lo || 1)) * 255; }));
    const t = new THREE.DataArrayTexture(data, size, size, names.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
    t.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy()); if (kind === 'color') t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true; out[kind] = t;
  }));
  return { uCol: { value: out.color }, uNrm: { value: out.normal }, uArm: { value: out.arm } };
}

// R = street-light pools, G = land proximity (shore foam), B = road closeness, A = building closeness (large-scale occlusion)
export function bakeWorld(city, mask) {
  const [mw, mh] = city.mask, w = mw >> 1, h = mh >> 1, [x0, z0] = city.bounds, n = w * h;
  const land = new Float32Array(n), road = new Float32Array(n), bld = new Float32Array(n), lamp = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const m = mask[y * 2 * mw + x * 2]; land[y * w + x] = m ? 1 : 0; road[y * w + x] = m === 1 ? 1 : 0; }
  const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d', { willReadFrequently: true });
  g.scale(0.5, 0.5); g.translate(-x0, -z0); g.fillStyle = '#fff';
  for (const b of city.buildings) { if (b.s === 'canopy') continue; g.beginPath(); b.r.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.fill(); }
  const bd = g.getImageData(0, 0, w, h).data; for (let i = 0; i < n; i++) bld[i] = bd[i * 4 + 3] / 255;
  const blur = (a, r, passes = 2) => {
    const t = new Float32Array(n), k = 1 / (2 * r + 1);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x <= r; x++) s += a[o + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { t[o + x] = s * k; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
      for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s * k; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
    }
    return a;
  };
  for (const [lx, lz, , nx, nz] of city.lamps) {
    const cx = (lx + nx * 2 - x0) / 2, cy = (lz + nz * 2 - z0) / 2, R = 13;
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, cx + R); x++) { const d = Math.hypot(x - cx, y - cy) / R; if (d < 1) lamp[y * w + x] += (1 - d) ** 2 * 1.0; }
  }
  const solidB = bld.slice(); blur(land, 4); blur(road, 1, 1); blur(bld, 3);
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { data[i * 4] = Math.min(255, lamp[i] * (1 - solidB[i] * 0.4) * 190); data[i * 4 + 1] = land[i] * 255; data[i * 4 + 2] = road[i] * 255; data[i * 4 + 3] = bld[i] * 255; }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return { tex: t, rect: new THREE.Vector4(x0, z0, w * 2, h * 2) };
}

// Hand-painted shop boards. Every name is invented for this game.
const SIGNS = [['चाय कट्टा', '#b3261e', '#ffe9b0'], ['SHREE LAXMI STORES', '#0f5e4a', '#ffd75e'], ['Bun Maska House', '#f2c230', '#5b1a12'], ['वडापाव सेंटर', '#d9480f', '#fff3d6'], ['NEW BHARAT TAILORS', '#1d3f72', '#fff'], ['Sagar Juice Centre', '#1f8a4c', '#fff6c2'], ['मोबाईल रिपेअर', '#20242c', '#45d0ff'], ['ANAND OPTICIANS', '#f4f1e8', '#9b1c1c'],
  ['Noor Attar & Perfumes', '#4a1d5c', '#f1cf7a'], ['किराणा भांडार', '#c98a12', '#3a0d0d'], ['CITY LIGHT PHARMACY', '#fff', '#0a7a3b'], ['Parvez Cycle Works', '#7a2417', '#ffe2a8'], ['पुस्तकालय BOOKS', '#264653', '#ffe8b8'], ['ROYAL SWEET MART', '#b01e5a', '#ffe36e'], ['Kohinoor Watch Co.', '#1b1b1b', '#d9b35b'], ['ताजी फळे', '#3f7d20', '#fff3b0'],
  ['HOTEL SAMUDRA', '#0b4f6c', '#fff'], ['Meenakshi Silks', '#8e1b3a', '#ffd166'], ['XEROX · LAMINATION', '#ffe14d', '#111'], ['पान शॉप', '#1c6b3a', '#ffe0a0'], ['STAR HAIR SALOON', '#e8e4da', '#19407c'], ['Udupi Tiffin Room', '#a63c06', '#fff0c9'], ['DECO HARDWARE', '#33415c', '#ffb703'], ['Lassi Ghar', '#f7f3e3', '#c1121f'],
  ['सोने चांदी JEWELS', '#5c0a1e', '#ffdf80'], ['PRINCE LUGGAGE', '#1d3557', '#f1faee'], ['Irani Cafe 1932', '#efe6cf', '#7b2d12'], ['स्टेशनरी मार्ट', '#2a6f97', '#fff'], ['GANESH ELECTRICALS', '#d62828', '#fff'], ['Masala Dosa Corner', '#2f6b2f', '#ffe9a8'], ['BOMBAY RECORDS', '#111', '#ff5d8f'], ['दूध डेअरी', '#e9f5ff', '#0353a4']];
export async function signAtlas() {
  await document.fonts.ready;
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1024; const g = cv.getContext('2d');
  SIGNS.forEach(([t, bg, fg], i) => {
    const x = (i % 4) * 512, y = (i >> 2) * 128; g.save(); g.beginPath(); g.rect(x, y, 512, 128); g.clip();
    g.fillStyle = bg; g.fillRect(x, y, 512, 128); g.strokeStyle = fg; g.lineWidth = 5; g.globalAlpha = 0.75; g.strokeRect(x + 9, y + 9, 494, 110); g.globalAlpha = 1;
    let s = 74; do { g.font = `${i % 3 === 2 ? '' : 'bold '}${s}px ${i % 3 === 2 ? '"Rozha One"' : '"Baloo 2"'}, sans-serif`; s -= 4; } while (g.measureText(t).width > 450);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#0005'; g.fillText(t, x + 259, y + 71); g.fillStyle = fg; g.fillText(t, x + 256, y + 67);
    for (let k = 0; k < 26; k++) { g.fillStyle = `rgba(40,25,10,${Math.random() * 0.09})`; g.fillRect(x + Math.random() * 512, y + Math.random() * 60, 1 + Math.random() * 5, 40 + Math.random() * 80); }
    g.restore();
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function waterNormals(size = 256) {
  const H = new Float32Array(size * size), waves = []; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 42; i++) { const k = 1 + Math.floor(rnd() * 13), a = rnd() * 6.283; waves.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), rnd() * 6.283, 1 / (k + 1.5)]); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let v = 0; for (const [a, b, p, w] of waves) v += w * (1 - Math.abs(Math.sin(((a * x + b * y) / size) * Math.PI * 2 * 0.5 * 2 + p))); H[y * size + x] = v; }
  const d = new Uint8Array(size * size * 4), at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const dx = (at(x - 1, y) - at(x + 1, y)) * 0.9, dy = (at(x, y - 1) - at(x, y + 1)) * 0.9, l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4; d[i] = (dx / l) * 127 + 128; d[i + 1] = (dy / l) * 127 + 128; d[i + 2] = 255 / l; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
