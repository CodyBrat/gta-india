// Builds the streets, kerbs, sea and every building from the compiled OpenStreetMap data.
import * as THREE from 'three';
import { cityMat, ctx } from './gfx.js';
import { waterNormals } from './textures.js';

const ST = { deco: 0, gothic: 1, modern: 2, colonial: 3, neo: 4, canopy: 5 }; // facade styles
const PLAIN = 6, ROOF = 7, TANK = 8;                                             // non-window surfaces
const GH = 4.2, FH = 3.4;                                                       // ground floor and storey heights

const PAL = {
  deco: [0xf0dfc0, 0xf3d9b8, 0xe8d3c0, 0xdfe3d2, 0xf2e6cf, 0xe9c9a4, 0xd9dfe0, 0xf0c8a8], gothic: [0xc79a6c, 0xb98a5e, 0xa98b6d, 0x9a8a78, 0xcaa478, 0x8f8375],
  modern: [0xd8d4cb, 0xc6c4bf, 0xe6e0d4, 0xb9b2a6, 0xcfc8bd], colonial: [0xe3b98a, 0xd9a07a, 0xc9d3c0, 0xe8d8b0, 0xcfa58e, 0xb7c4c9, 0xead0a0, 0xd6b7a2], neo: [0xe5d8bd, 0xd9c9a8, 0xcbbda3, 0xdcd3c3], canopy: [0x9aa3a8],
};
const c3 = new THREE.Color();
// The street plan is real and fixed. Everything OpenStreetMap does not record (shops, rooftop clutter, parked cars) grows from this one number.
export const SEED = Number(new URLSearchParams(globalThis.location?.search || '').get('seed')) || 0;
export const rnd = (s) => { const x = Math.sin((s + SEED * 7.31) * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// Mesh quantization: positions become 16-bit steps of 1/128 m on one city-wide lattice, so neighbouring tiles still meet exactly.
const STEP = 128, PACK = [1, 2048, 64, 256];
function packed(p, n, attrs, idx, mat) {
  const g = new THREE.BufferGeometry(), N = p.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; } const o = [Math.round((lo[0] + hi[0]) / 2), 0, Math.round((lo[2] + hi[2]) / 2)], fits = [0, 1, 2].every((k) => hi[k] - o[k] < 255 && o[k] - lo[k] < 255), nr = new Int8Array(N * 4);
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) nr[i * 4 + k] = Math.round(n[i * 3 + k] * 127); if (fits) { const q = new Int16Array(N * 4); for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) q[i * 4 + k] = Math.round((p[i * 3 + k] - o[k]) * STEP); g.setAttribute('position', new THREE.BufferAttribute(q, 4)); } else g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true)); for (const k in attrs) g.setAttribute(k, attrs[k]); g.setIndex(N > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1)); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; if (fits) { m.matrix.makeScale(1 / STEP, 1 / STEP, 1 / STEP).setPosition(o[0], o[1], o[2]); m.matrixWorldNeedsUpdate = true; } return m;
}

class Buf { // growable vertex soup with the facade attributes
  constructor() { this.p = []; this.n = []; this.uv = []; this.b = []; this.c = []; this.i = []; this.count = 0; }
  v(x, y, z, nx, ny, nz, u, w, st, seed, H, bw, col) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, w); this.b.push(st, seed, H, bw); this.c.push(col.r, col.g, col.b); return this.count++; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // flat quad from 4 points, counter-clockwise seen from outside
  face(P, st, seed, col) {
    const [a, b, , d] = P, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const id = P.map((q) => this.v(q[0], q[1], q[2], nx, ny, nz, Math.abs(ny) > 0.7 ? q[0] : q[0] * nz - q[2] * nx, Math.abs(ny) > 0.7 ? q[2] : q[1], st, seed, 0, 3, col)); this.quad(...id);
  }
  box(cx, cy, cz, sx, sy, sz, st, seed, col, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot), P = (x, y, z) => [cx + x * c - z * s, cy + y, cz + x * s + z * c], x = sx / 2, z = sz / 2, y = sy;
    this.face([P(-x, 0, z), P(x, 0, z), P(x, y, z), P(-x, y, z)], st, seed, col); this.face([P(x, 0, -z), P(-x, 0, -z), P(-x, y, -z), P(x, y, -z)], st, seed, col);
    this.face([P(x, 0, z), P(x, 0, -z), P(x, y, -z), P(x, y, z)], st, seed, col); this.face([P(-x, 0, -z), P(-x, 0, z), P(-x, y, z), P(-x, y, -z)], st, seed, col);
    this.face([P(-x, y, z), P(x, y, z), P(x, y, -z), P(-x, y, -z)], st, seed, col);
  }
  lathe(cx, cy, cz, prof, seg, st, seed, col, rot = 0) { // [radius, y] profile, bottom to top
    const rows = prof.map(([r, y], k) => { const a = prof[Math.max(0, k - 1)], b = prof[Math.min(prof.length - 1, k + 1)], tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nr = (b[1] - a[1]) / tl, ny = -(b[0] - a[0]) / tl, out = []; for (let s = 0; s <= seg; s++) { const t = rot + (s / seg) * Math.PI * 2, c = Math.cos(t), z = Math.sin(t); out.push(this.v(cx + c * r, cy + y, cz + z * r, c * nr, ny, z * nr, (s / seg) * 6.28 * Math.max(r, 0.5), y, st, seed, 0, 3, col)); } return out; });
    for (let k = 0; k + 1 < rows.length; k++) for (let s = 0; s < seg; s++) this.quad(rows[k][s], rows[k + 1][s], rows[k + 1][s + 1], rows[k][s + 1]);
  }
  // free-standing walls that carry the full window shader: n-sided towers and blocks
  prism(cx, cz, r, n, y0, y1, st, seed, col, rot = 0, bays = 1, sx = 1) { const q = Array.from({ length: n }, (_, i) => { const a = rot + ((i + 0.5) / n) * Math.PI * 2; return [cx + Math.cos(a) * r * sx, cz + Math.sin(a) * r]; }), off = y0 > 1 ? y0 - GH : 0, H = y1 - off; for (let i = 0; i < n; i++) { const a = q[(i + 1) % n], c = q[i], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz), v = (p, y, u) => this.v(p[0], y, p[1], dz / l, 0, -dx / l, u, y - off, st, seed + 10, H, l / bays, col); this.quad(v(a, y0, 0), v(a, y1, 0), v(c, y1, bays), v(c, y0, bays)); } }
  mesh(mat) { // 32 bytes a vertex instead of 44; the facade shader unpacks aB
    const n = this.count, B = new Uint16Array(n * 4), C = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { for (let k = 0; k < 4; k++) B[i * 4 + k] = Math.max(0, Math.min(65535, Math.round(this.b[i * 4 + k] * PACK[k]))); for (let k = 0; k < 3; k++) C[i * 4 + k] = Math.round(Math.sqrt(Math.min(1, this.c[i * 3 + k])) * 255); }
    return packed(this.p, this.n, { uv: new THREE.Float32BufferAttribute(this.uv, 2), aB: new THREE.BufferAttribute(B, 4), aC: new THREE.BufferAttribute(C, 4, true) }, this.i, mat);
  }
}

// Shop interiors. Each open bay is a real little room traced per pixel: shelves on three walls, a counter, someone behind it.
// What is on the shelves follows the signboard. 0 cafe, 1 provisions, 2 cloth, 3 watches, phones and gold, 4 books and records, 5 bulky goods, 6 fruit
const SHOP = /* glsl */ `
const int KT[32] = int[32]( 0, 1, 0, 0, 2, 0, 3, 3, 1, 1, 1, 5, 4, 0, 3, 6, 0, 2, 4, 1, 3, 0, 5, 0, 3, 5, 0, 4, 3, 0, 4, 1 );
vec3 pal( float h ){ float v = fract( h * 7.13 ); return mix( vec3( .5, .44, .36 ), .5 + .5 * cos( 6.283 * ( h * .62 - .06 + vec3( 0., .3, .58 ) ) ), .5 ) * ( .55 + .6 * v ); } // printed card and cloth, not neon
float nz( float v ){ return abs( v ) < 1e-3 ? ( v < 0. ? -1e-3 : 1e-3 ) : v; }
vec4 goods( vec2 u, int ty, float sd, float px ){ // colour and coverage of stock on a wall of shelves, in metres
  float rh = ty == 2 ? .42 : ty == 5 ? .66 : ty == 4 ? .36 : ty == 3 ? .46 : .4, wd = ty == 2 ? .46 : ty == 4 ? .055 : ty == 5 ? .5 : ty == 3 ? .22 : .125;
  float ro = floor( u.y / rh ), y = u.y - ro * rh, x = u.x / wd + h21( vec2( ro, sd ) ) * 3., c = floor( x ), fx = fract( x ) - .5, a = h21( vec2( c + sd * 17., ro ) ), b = h21( vec2( ro + sd * 5., c * 1.7 ) );
  if ( y < .035 ) return vec4( ty == 3 ? vec3( .55, .6, .6 ) : vec3( .36, .22, .11 ), 1. );
  y -= .035; vec3 col = pal( a ); float ih = rh * ( .5 + .38 * b ), iw = .44;
  if ( ty == 2 ) { ih = rh * ( .62 + .24 * b ); col = pal( h21( vec2( c * 3.1 + floor( y / .052 ), ro + sd ) ) ) * ( .6 + .4 * smoothstep( 0., .02, mod( y, .052 ) ) ); }
  else if ( ty == 4 ) { col = mix( col, vec3( .55, .44, .32 ), .35 ); iw = .47; ih = rh * ( .62 + .26 * b ); col = mix( col, vec3( .85, .75, .5 ), step( abs( y - ih * .75 ), .012 ) ); }
  else if ( ty == 3 ) { col = mix( vec3( .8, .68, .42 ), pal( a ), .4 ); iw = .3; ih = rh * ( .3 + .3 * b ); }
  else if ( ty == 5 ) { col = mix( vec3( .46, .33, .19 ), pal( a ), .5 ); col *= .8 + .2 * step( .04, abs( fx ) ); }
  else { float g = floor( c / 3. ); col = pal( h21( vec2( g + sd * 9., ro ) ) ); ih = rh * ( .5 + .34 * h21( vec2( g + 3., ro + sd ) ) ); col = mix( col, vec3( .88, .84, .74 ), step( abs( y - ih * .5 ), ih * .16 ) ); } // the same brand sits three across
  float k = step( y, ih ) * step( abs( fx ), iw ), far = smoothstep( wd * .3, wd * 1.1, px ); col *= 1. - .6 * pow( abs( fx * 2. ), 2.5 );
  return vec4( mix( col, vec3( .33, .27, .22 ), far ) * .8, mix( k, .72, far ) );
}
vec3 room( vec2 p, vec3 rd, float hw, float top, int ty, float sd, float px ){
  p = clamp( p, vec2( .02 - hw, .02 ), vec2( hw - .02, top - .02 ) ); // far away one pixel is wider than the doorway; a ray that starts outside the room runs backwards and the falloff below explodes
  float D = 3.7, tx = ( ( rd.x > 0. ? hw : -hw ) - p.x ) / nz( rd.x ), th = ( ( rd.y > 0. ? top : 0. ) - p.y ) / nz( rd.y ), tz = D / nz( rd.z ), t = min( tx, min( th, tz ) );
  vec3 ro = vec3( p, 0. ), h = ro + rd * t, wc = ty == 0 ? mix( vec3( .3, .5, .46 ), vec3( .62, .5, .3 ), step( .5, fract( sd * 7.3 ) ) ) : mix( vec3( .56, .6, .52 ), vec3( .64, .53, .43 ), fract( sd * 7.3 ) ), c; px *= 1.6;
  if ( t == th ) { if ( rd.y > 0. ) { if ( abs( abs( h.x ) - hw * .5 ) < .045 && abs( h.z - 1.7 ) < .75 ) return vec3( 4.2, 4.1, 3.6 ); c = vec3( .62 ); } else { vec2 q = floor( h.xz / .36 ); c = mix( vec3( .5, .46, .4 ), ty == 0 ? vec3( .22, .1, .08 ) : vec3( .36, .33, .3 ), step( .5, fract( ( q.x + q.y ) * .5 ) ) ); } }
  else { bool back = t == tz; vec2 u = back ? vec2( h.x + hw, h.y ) : vec2( h.z + 7., h.y );
    if ( ty == 0 ) { c = u.y < 1.15 ? mix( vec3( .74, .72, .66 ), vec3( .5 ), step( .94, max( fract( u.x / .15 ), fract( u.y / .15 ) ) ) * step( px, .03 ) ) : wc; // tiled wainscot, menu board, jars
      if ( back ) { vec2 m = abs( vec2( h.x, h.y - 2.25 ) ) - vec2( hw * .62, .3 ); if ( max( m.x, m.y ) < 0. ) { c = vec3( .03, .05, .045 ); vec2 l = vec2( h.x + hw * .55, 2.5 - h.y ) / vec2( .07, .11 ); if ( l.y > 0. && l.y < 5. && h21( floor( l ) + sd ) > .3 && fract( l.y ) > .35 && fract( l.x ) > .2 ) c = vec3( .75, .72, .6 ) * ( 1. - smoothstep( .03, .09, px ) * .6 ); } else if ( max( m.x, m.y ) < .035 ) c = vec3( .4, .24, .1 ); else if ( u.y > 1.15 && u.y < 1.85 ) { vec4 g = goods( vec2( u.x, u.y - 1.17 ), 1, sd, px ); c = mix( wc * .55, g.rgb, g.a ); } }
      else { vec2 m = abs( vec2( fract( h.z / 1.2 ) * 1.2 - .6, h.y - 1.85 ) ) - vec2( .26, .32 ); if ( max( m.x, m.y ) < 0. ) c = max( m.x, m.y ) > -.035 ? vec3( .3, .18, .08 ) : pal( floor( h.z / 1.2 ) * .37 + sd ) * .55; } }
    else { vec4 g = goods( u, ty == 6 ? 1 : ty, sd + ( back ? 0. : rd.x > 0. ? 3. : 5. ), px ); c = mix( wc * .3, g.rgb, g.a ); if ( u.y > 2.55 ) c = wc; } }
  // counter, or the fruit stand that spills towards the street
  bool fr = ty == 6; vec3 lo = fr ? vec3( -hw * .92, 0., .3 ) : vec3( -hw, 0., 1.2 ), hi = fr ? vec3( hw * .92, .82, 1.25 ) : vec3( hw * .38, .98, 1.75 ), iv = 1. / vec3( nz( rd.x ), nz( rd.y ), nz( rd.z ) ), a = ( lo - ro ) * iv, b = ( hi - ro ) * iv, mn = min( a, b ), mx = max( a, b ); float t0 = max( mn.x, max( mn.y, mn.z ) ), t1 = min( mx.x, min( mx.y, mx.z ) );
  if ( t0 < t1 && t0 > 0. && t0 < t ) { t = t0; h = ro + rd * t; if ( t0 == mn.y ) { if ( fr ) { vec2 q = h.xz / .1, i = floor( q ); float cr = floor( h.x / .5 ), e = length( fract( q ) - .5 ), hue = h21( vec2( cr, sd ) ); vec3 fc = hue < .3 ? vec3( .85, .36, .04 ) : hue < .55 ? vec3( .7, .06, .04 ) : hue < .8 ? vec3( .8, .62, .08 ) : vec3( .28, .5, .08 ); c = fc * ( .75 + .5 * h21( i ) ) * mix( mix( .25, 1.15, smoothstep( .52, .1, e ) ), .75, smoothstep( .03, .1, px ) ); if ( abs( fract( h.x / .5 ) - .5 ) > .46 ) c = vec3( .4, .26, .12 ); } else c = ty == 3 || ty == 0 ? vec3( .6, .66, .64 ) : vec3( .4, .25, .12 ); }
    else { vec2 u = vec2( t0 == mn.x ? h.z : h.x + hw, h.y ); if ( fr ) c = vec3( .42, .27, .13 ) * ( .55 + .45 * step( .2, fract( u.y / .14 ) ) ) * ( .85 + .15 * step( .08, fract( u.x / .5 ) ) ); else if ( ( ty == 0 || ty == 3 ) && u.y > .22 && u.y < .92 ) { vec4 g = goods( u - vec2( 0., .24 ), ty == 0 ? 1 : 3, sd + 8., px ); c = mix( vec3( .2, .17, .12 ), g.rgb * 1.5, g.a ) + .05; } else c = mix( vec3( .3, .17, .08 ), vec3( .2, .11, .05 ), step( .9, fract( u.x / .55 ) ) ); } }
  // the shopkeeper stands just behind it
  float tk = 2.05 / nz( rd.z ); if ( tk > 0. && tk < t && fract( sd * 13.7 ) > .22 ) { vec2 q = ( ro + rd * tk ).xy - vec2( hw * ( fract( sd * 5.1 ) - .75 ) * .8, 0. ); float hd = length( ( q - vec2( 0., 1.56 ) ) * vec2( 1., .82 ) ), bw_ = .205 - .5 * pow( max( q.y - 1.25, 0. ), 1.6 ), sk = .6 + .4 * fract( sd * 3.3 );
    if ( hd < .1 ) { c = q.y > 1.6 || abs( q.x ) > .088 ? vec3( .03, .025, .02 ) : vec3( .4, .23, .14 ) * sk; c *= 1. - 25. * q.x * q.x; t = tk; h.z = 2.05; } else if ( abs( q.x ) < .045 && q.y > 1.38 && q.y < 1.52 ) { c = vec3( .33, .19, .11 ) * sk; t = tk; h.z = 2.05; } else if ( q.y > .5 && q.y < 1.43 && abs( q.x ) < bw_ + .035 ) { c = abs( q.x ) > .165 && q.y < 1.2 ? vec3( .38, .22, .13 ) * sk : mix( pal( fract( sd * 9.1 ) ), vec3( .8 ), .3 ) * .75; c *= 1. - 9. * q.x * q.x; t = tk; h.z = 2.05; } }
  // strips of packets hanging in the doorway
  if ( ty == 1 ) { float ts = .28 / nz( rd.z ); vec2 q = ( ro + rd * ts ).xy; float sx = q.x / .2, sy = ( top - q.y ) / .13; if ( ts > 0. && abs( q.x ) > hw * .5 && abs( q.x ) < hw * .97 && sy > .3 && sy < 6. + 2. * h21( vec2( floor( sx ), sd ) ) && abs( fract( sx ) - .5 ) < .34 && fract( sy ) > .08 ) { c = pal( h21( vec2( floor( sx ), sd + 2. ) ) ) * ( .65 + .35 * fract( sy ) ); h.z = .3; } }
  h.z = clamp( h.z, 0., D ); return c * ( .34 + .5 * exp( -h.z * .75 ) + .5 * exp( -pow( ( h.z - 1.9 ) * .8, 2. ) ) * smoothstep( -.4, 2., h.y ) );
}`;

const FACADE = /* glsl */ `
{
  float st = floor( vB.x + .5 ), seed = vB.y; bool civic = seed > 5.; if ( civic ) seed = fract( seed ); float H = vB.z, bw = vB.w;
  vec3 N = normalize( vWN ), T = vec3( -N.z, 0., N.x ), col = vC * vC;
  float rough = .86, metal = 0., ao = 1.; vec3 emi = vec3( 0. ), nrm = N;
  vec3 V = normalize( cameraPosition - vWP );
  vec2 tuv = abs( N.y ) > .7 ? vWP.xz : vec2( vU.x * ( st < 5.5 ? bw : 1. ), vWP.y );
  float lay = ( st == 1. || ( st == 4. && seed < .5 ) || ( st == 6. && seed > 1. ) ) ? 7. : 6.;
  vec3 tc = texture( uCol, vec3( tuv * ( lay == 7. ? .34 : .22 ), lay ) ).rgb, tn = texture( uNrm, vec3( tuv * ( lay == 7. ? .34 : .22 ), lay ) ).rgb * 2. - 1.;
  float tl = dot( tc, vec3( .333 ) );
  vec3 wall = lay == 7. ? col * ( .45 + tl * 2.1 ) * mix( vec3( 1. ), tc / max( tl, .02 ), .35 ) : col * ( .55 + tl * .9 );
  if ( st < 5.5 || st == 6. ) { // monsoon streaks, damp bases and patched paint
    float gr = fbm( vec2( tuv.x * .9 + seed * 40., tuv.y * .11 ) ), pt = fbm( tuv * .33 + seed * 90. );
    float amt = st == 2. ? .22 : .5;
    wall *= 1. - amt * smoothstep( .48, .8, gr ) * .75; wall *= 1. - amt * .5 * smoothstep( .55, .75, pt );
    wall *= mix( .72, 1., smoothstep( .0, 1.6, vWP.y + gr * .8 ) );
  }
  vec3 alb = wall;
  if ( st < 5. ) {
    nrm = normalize( N + ( T * tn.x + vec3( 0, 1, 0 ) * tn.y ) * ( lay == 7. ? .55 : .3 ) );
    vec3 vt = vec3( dot( V, T ), V.y, max( dot( V, N ), .06 ) );
    float y = vU.y, px = max( fwidth( vU.x ) * bw, fwidth( y ) ), far = smoothstep( .25, 1.1, px );
    float id = floor( vU.x ), fx = fract( vU.x ), floors = floor( ( H - ${GH} - .5 ) / ${FH} );
    if ( y > ${GH.toFixed(1)} ) {
      float fy = ( y - ${GH} ) / ${FH}, f = floor( fy ); fy = fract( fy );
      if ( f < floors && bw > 1.6 ) {
        vec2 p = vec2( ( fx - .5 ) * bw, ( fy - .5 ) * ${FH} ), hs; float dep = .28, r1 = h21( vec2( id + seed * 311., f + seed * 57. ) ), r2 = h21( vec2( f * 7.3 + seed * 91., id * 3.1 ) );
        bool glassy = st == 2. && seed < .55;
        if ( st == 0. ) hs = vec2( min( bw * .36, 1.15 ), .78 ); else if ( st == 1. ) hs = vec2( min( bw * .27, .68 ), 1.12 );
        else if ( st == 2. ) hs = glassy ? vec2( bw * .5 - .05, 1.5 ) : vec2( bw * .5 - .28, .95 ); else if ( st == 3. ) hs = vec2( min( bw * .25, .6 ), 1. ); else hs = vec2( min( bw * .26, .7 ), 1.1 );
        if ( glassy ) dep = .1;
        #define WIN( q ) ( st == 1. ? max( max( abs( q.x ) - hs.x, -hs.y - q.y ), q.y > hs.y - hs.x * 1.5 ? length( vec2( abs( q.x ) + hs.x * .7, q.y - hs.y + hs.x * 1.5 ) ) - hs.x * 1.7 : -1. ) : max( abs( q.x ) - hs.x, abs( q.y ) - hs.y ) )
        float d0 = WIN( p ), m0 = 1. - smoothstep( -px * .5, px * .5, d0 );
        vec2 q = p - vt.xy / vt.z * dep; float d1 = WIN( q ), m1 = 1. - smoothstep( -px * .5, px * .5, d1 );
        // moulding around the opening, sill and the shade cast by the chajja above it
        if ( st != 2. ) { float tr = smoothstep( .17 + px, .17, d0 ) * ( 1. - m0 ); alb = mix( alb, alb * ( st == 1. ? 1.28 : 1.14 ), tr * ( 1. - far ) ); }
        alb *= 1. - .28 * ( 1. - far ) * smoothstep( .8, 0., ${FH} * .5 - p.y ) * ( st == 2. ? .3 : 1. );
        vec3 rev = wall * .5; alb = mix( alb, rev, m0 ); ao = mix( ao, .55, m0 ); // reveal
        if ( m0 * m1 > .001 ) {
          vec3 ro = vec3( q, 0. ), rd = vec3( -vt.xy, vt.z ); rd /= length( rd ); // room behind the glass
          vec3 rm = vec3( bw * .5, ${FH} * .5, 3.6 );
          vec3 tt = vec3( ( sign( rd.x ) * rm.x - ro.x ) / ( abs( rd.x ) < 1e-3 ? 1e-3 : rd.x ), ( sign( rd.y ) * rm.y - ro.y ) / ( abs( rd.y ) < 1e-3 ? 1e-3 : rd.y ), rm.z / rd.z );
          float tm = min( tt.x, min( tt.y, tt.z ) ); vec3 hp = ro + rd * tm;
          vec3 rc = mix( vec3( .75, .62, .45 ), mix( vec3( .55, .7, .66 ), vec3( .8, .55, .5 ), r2 ), step( .5, r1 ) );
          if ( tm == tt.y ) rc = rd.y > 0. ? vec3( .8 ) : vec3( .28, .2, .15 );
          if ( tm == tt.z ) rc *= .55 + .45 * step( .35, abs( fract( hp.x * .7 + r1 ) - .5 ) * 2. ) * step( hp.y, .6 ); // cupboards and frames
          rc *= mix( 1., .45, clamp( hp.z / 3.6, 0., 1. ) );
          float lit = step( mix( 1.1, st == 2. ? .5 : .56, smoothstep( .15, .8, uNight ) ), r1 );
          vec3 lc = r2 < .55 ? vec3( 1., .72, .4 ) : r2 < .85 ? vec3( .82, .95, 1. ) : vec3( 1., .5, .35 );
          float cur = smoothstep( .02, -.02, abs( q.x ) - hs.x * ( r2 * 1.3 - .25 ) ); // curtains leave a gap in the middle
          vec3 inside = mix( mix( vec3( .55, .2, .16 ), vec3( .75, .7, .55 ), step( .5, fract( r1 * 7. ) ) ), rc, r2 > .82 ? 1. : cur );
          vec3 g = inside * .16; float gr = .06, gm = .0;
          vec3 tint = glassy ? mix( vec3( .32, .43, .47 ), vec3( .42, .36, .28 ), step( .3, seed ) ) : vec3( .3 );
          g = mix( g, tint, glassy ? .75 : .3 ); gm = glassy ? .92 : .5;
          emi += inside * lc * lit * uNight * ( .75 + .5 * r2 ) * m0 * m1;
          // frames, mullions, half-open wooden shutters
          float fr = min( abs( d1 ), min( abs( q.x ), st == 0. ? abs( q.y - .28 ) : st == 2. ? 9. : abs( q.y - hs.y * .35 ) ) );
          float fm = ( 1. - smoothstep( .035, .035 + px, fr ) ) * ( 1. - far * .7 );
          vec3 fc = st == 2. ? vec3( .1 ) : r2 < .4 && st != 1. ? vec3( .7 ) : seed < .5 ? vec3( .12, .2, .16 ) : vec3( .2, .1, .05 );
          float sh = st == 3. || st == 4. ? step( .52, r2 ) * step( hs.x * ( r1 > .5 ? -1. : .15 ), q.x ) : 0.;
          if ( sh > .5 ) { fm = 1.; fc = ( seed < .33 ? vec3( .1, .25, .2 ) : seed < .66 ? vec3( .28, .15, .08 ) : vec3( .16, .24, .32 ) ) * ( .65 + .35 * step( .4, fract( q.y * 11. ) ) ); }
          emi *= 1. - fm; g = mix( g, fc, fm ); gr = mix( gr, .7, fm ); gm *= 1. - fm;
          float k = m0 * m1; alb = mix( alb, g, k ); rough = mix( rough, gr, k ); metal = gm * k; ao = mix( ao, 1., k );
          nrm = normalize( mix( nrm, N + ( T * ( r1 - .5 ) + vec3( 0, 1, 0 ) * ( r2 - .5 ) ) * .035, k ) ); // panes never sit perfectly flat
        }
        if ( glassy ) { float sp = smoothstep( ${FH} * .5 - .22 - px, ${FH} * .5 - .22, abs( p.y ) ); alb = mix( alb, vec3( .12, .13, .14 ), sp * .6 ); }
      }
    } else if ( H > 6. && bw > 1.6 ) { // street level: shops, arcades, lobbies
      float r = h21( vec2( id * 3.7 + seed * 77., seed * 13. ) ); vec2 p = vec2( ( fx - .5 ) * bw, y );
      bool shop = !civic && r < ( st == 2. ? .35 : st == 1. ? .45 : .74 );
      float hw = bw * .5 - .22, top = shop ? 2.95 : 2.7, a = st == 1. || st == 4. ? max( abs( p.x ) - hw, p.y > top - hw * .5 ? length( vec2( p.x, ( p.y - top + hw * .5 ) * 1.7 ) ) - hw : -1. ) : max( abs( p.x ) - hw, p.y - top );
      float m = 1. - smoothstep( -px * .5, px * .5, a );
      if ( shop ) {
        float open = step( .24, fract( r * 9.7 ) ), k = floor( h21( vec2( id * 1.37 + 5., seed * 191. ) ) * 31.99 );
        vec3 shut = mix( vec3( .3, .34, .36 ), mix( vec3( .16, .32, .38 ), vec3( .34, .2, .12 ), step( .7, fract( r * 57. ) ) ), step( .4, fract( r * 31. ) ) ); shut *= ( .7 + .3 * sin( p.y * 62. ) * ( 1. - far ) ) * ( .75 + .4 * fbm( p * vec2( 3., 1.1 ) + id * 7. ) ); if ( p.y < .16 ) shut = vec3( .1 ); // rusting roller shutters
        vec3 inn = m > .001 && open > .5 ? room( p, vec3( -vt.xy, vt.z ), hw, top, KT[ int( k ) ], h21( vec2( id + 1., seed * 37. ) ), px ) : vec3( 0. );
        alb = mix( alb, open > .5 ? inn * .3 : shut, m ); rough = mix( rough, open > .5 ? .85 : .5, m ); metal = m * ( 1. - open ) * .5; ao = mix( ao, open > .5 ? .45 : .85, m ); nrm = normalize( mix( nrm, N, m * open ) );
        emi += m * open * inn * mix( vec3( .3, .29, .27 ), vec3( 1.25, 1.02, .7 ), smoothstep( .15, .9, uNight ) ); // the tube lights are always on
        float sg = step( 3.02, y ) * step( y, 3.98 ) * step( abs( p.x ), bw * .5 - .08 );
        if ( sg > .5 ) { vec2 suv = vec2( 1. - ( p.x / ( bw - .16 ) + .5 ), ( y - 3.02 ) / .96 ); vec3 s = textureGrad( uSign, vec2( ( mod( k, 4. ) + suv.x ) / 4., 1. - ( floor( k / 4. ) + 1. - suv.y ) / 8. ), dFdx( vec2( -vU.x * .25, y * .13 ) ), dFdy( vec2( -vU.x * .25, y * .13 ) ) ).rgb; alb = s * .85; rough = .5; metal = 0.; emi += s * uNight * step( .35, fract( r * 5.3 ) ) * 1.1; }
      } else {
        float w2 = min( hw * .82, .82 ), kd = fract( r * 23. ), aa = max( px, .004 ); vec3 dc = kd < .33 ? vec3( .07, .15, .14 ) : kd < .66 ? vec3( .2, .1, .045 ) : vec3( .1, .13, .2 ); alb = mix( alb, wall * .86, m );
        if ( st == 2. ) { // lobby glass between slim mullions
          float g = step( abs( p.x ), hw ) * step( .12, p.y ) * step( p.y, top ), ml = 1. - smoothstep( .03, .03 + aa, min( abs( p.x ), abs( p.y - 2.1 ) ) ); vec2 q = p - vt.xy / vt.z * 2.4; vec3 lob = mix( vec3( .2, .16, .12 ), vec3( .5, .42, .32 ), step( .9, q.y ) ) * ( .5 + .5 * step( .08, abs( fract( q.x * .5 ) - .5 ) ) );
          alb = mix( alb, mix( lob * .3 + .03, vec3( .16 ), ml ), g ); rough = mix( rough, mix( .06, .4, ml ), g ); metal = g * .55; emi += g * ( 1. - ml ) * lob * vec3( 1., .8, .55 ) * mix( .08, .7, uNight );
        } else if ( kd < .4 ) { // folding steel gate with the stairs behind it
          float g = step( abs( p.x ), w2 ) * step( p.y, 2.45 ); vec2 q = p - vt.xy / vt.z * 1.1; float sf = fract( q.y / .19 ); vec3 stc = vec3( .34, .3, .24 ) * ( .35 + .65 * step( .3, sf ) ) * ( 1. - .3 * smoothstep( 0., 2.4, q.y ) ) * step( abs( q.x ), w2 );
          float la = min( abs( fract( ( p.x + p.y * .6 ) * 5. ) - .5 ), abs( fract( ( p.x - p.y * .6 ) * 5. ) - .5 ) ) / 5., ba = abs( fract( p.x * 5. ) - .5 ) / 5., gr = 1. - smoothstep( .007, .007 + aa, min( la, ba ) ); gr = mix( gr, .3, smoothstep( .03, .12, px ) );
          alb = mix( alb, mix( stc * .5, vec3( .14, .15, .16 ), gr ), g ); emi += g * ( 1. - gr ) * stc * vec3( 1., .8, .5 ) * mix( .05, .55, uNight ); rough = mix( rough, .6, g ); ao = mix( ao, .7, g );
        } else if ( kd < .72 ) { // panelled double door under a fanlight
          float g = step( abs( p.x ), w2 ) * step( p.y, 2.15 ), fl = step( abs( p.x ), w2 ) * step( 2.22, p.y ) * step( p.y, top - .06 ); vec2 q = vec2( fract( abs( p.x ) / w2 ) * w2, mod( p.y - .1, .68 ) ), b = min( q - vec2( .1, .08 ), vec2( w2 - .1, .6 ) - q ); float pn = min( b.x, b.y ), bev = smoothstep( .0, .03, pn ) - smoothstep( .03, .06, pn );
          vec3 d = dc * ( .8 + .5 * vn( p * vec2( 34., 3. ) ) ) * ( 1. - .45 * ( 1. - smoothstep( .008, .008 + aa, abs( p.x ) ) ) ) * ( 1. - .35 * bev * ( 1. - far ) ); d = mix( d, vec3( .5, .36, .12 ), step( length( vec2( abs( p.x ) - .09, p.y - 1.02 ) ), .035 ) );
          alb = mix( alb, d, g ); alb = mix( alb, mix( vec3( .06, .07, .07 ), dc, 1. - smoothstep( .02, .02 + aa, abs( fract( p.x * 2.4 ) - .5 ) / 2.4 ) ), fl ); rough = mix( rough, .45, g ); emi += fl * vec3( 1., .7, .35 ) * uNight * .35;
        } else { // shuttered window with bars over a painted dado
          float g = step( abs( p.x ), w2 ) * step( 1., p.y ) * step( p.y, 2.4 ), op = step( .45, fract( r * 61. ) ) * step( abs( p.x ), w2 * .5 ), ba = 1. - smoothstep( .009, .009 + aa, abs( fract( p.x * 7. ) - .5 ) / 7. ); vec3 lv = dc * 1.5 * ( .6 + .4 * step( .4, fract( p.y * 14. ) ) * ( 1. - far ) + .2 * far );
          alb = mix( alb, mix( lv, mix( vec3( .05 ), vec3( .13 ), ba ), op ), g ); alb *= mix( 1., .72, step( p.y, .85 ) * m ); emi += g * op * ( 1. - ba ) * vec3( 1., .65, .32 ) * uNight * .5; rough = mix( rough, .55, g );
        }
        ao = mix( ao, ao * .9, m );
      }
    }
  } else if ( st == 5. ) { alb = col * ( .6 + .4 * step( .5, fract( ( abs( N.y ) > .5 ? vWP.x : vU.x * bw ) * 2.5 ) ) ); rough = .5; metal = .5; }
  else if ( st == 6. ) { nrm = normalize( N + ( abs( N.y ) > .7 ? vec3( tn.x, 0., tn.y ) : T * tn.x + vec3( 0, 1, 0 ) * tn.y ) * .3 ); }
  else if ( st == 7. ) { // flat terrace roofs, tarred and patched after every monsoon
    vec3 rc = texture( uCol, vec3( vWP.xz * .16, 8. ) ).rgb, rn = texture( uNrm, vec3( vWP.xz * .16, 8. ) ).rgb * 2. - 1.; alb = mix( rc, vec3( dot( rc, vec3( .33 ) ) ), .5 ) * mix( vec3( 1.05, 1., .94 ), vec3( .6, .62, .66 ), smoothstep( .4, .65, fbm( vWP.xz * .07 + seed * 20. ) ) ) * .95; nrm = normalize( N + vec3( rn.x, 0., rn.y ) * .5 );
  } else { alb = col; rough = .42; }
  if ( N.y > .5 ) { rough = mix( rough, .16, uWet * .7 ); alb *= 1. - uWet * .3; }
  alb *= 1. - .16 * uWet; ao *= mix( .62, 1., smoothstep( 0., 7., vWP.y ) );
  diffuseColor.rgb = alb; sRough = rough; sMetal = metal; sN = nrm; sEmi = emi; sAO = ao;
}`;

const GROUND = /* glsl */ `
{
  float L = floor( vL + .5 ); vec4 wt = worldTex( vWP.xz ); vec2 w = vWP.xz; vec3 N = normalize( vWN );
  float lay = L == 0. ? 0. : L == 1. ? 1. : L == 2. ? 2. : L == 3. ? 3. : L == 4. ? 4. : L == 5. ? 4. : L == 6. ? 5. : L == 8. ? 2. : 2.;
  float sc = L == 0. ? .19 : L == 1. ? .36 : L == 3. ? .21 : L == 6. ? .3 : .22; vec2 uv = abs( N.y ) > .5 ? w * sc : vec2( w.x + w.y, vWP.y ) * sc;
  vec2 gx = dFdx( uv ), gy = dFdy( uv ); float cd_ = length( cameraPosition - vWP ), hgt = 1.;
  if ( uPom > .5 && N.y > .5 && cd_ < 26. && ( L == 0. || L == 1. || L == 6. ) ) { // parallax occlusion: walk the eye ray down into the height map until it hits stone
    vec3 V = normalize( cameraPosition - vWP ); float dep = ( L == 0. ? .016 : .03 ) * smoothstep( 26., 12., cd_ ), z = 0., h = 0., ph = 0.; const float S = 1. / 14.; vec2 st = -V.xz / max( V.y, .16 ) * dep * sc * S, u = uv;
    for ( int i = 0; i < 14; i++ ) { h = 1. - textureGrad( uNrm, vec3( u, lay ), gx, gy ).a; if ( z >= h ) break; ph = h - z; z += S; u += st; } float over = z - h, k = over / max( over + ph, 1e-4 ); uv = u - st * clamp( k, 0., 1. ); hgt = 1. - h; }
  float big = fbm( w * .045 ), mid = fbm( w * .31 + 11. );
  vec3 c = textureGrad( uCol, vec3( uv, lay ), gx, gy ).rgb, c2 = texture( uCol, vec3( uv.yx * .37 + .31, lay ) ).rgb, n = textureGrad( uNrm, vec3( uv, lay ), gx, gy ).rgb * 2. - 1., arm = textureGrad( uArm, vec3( uv, lay ), gx, gy ).rgb;
  c = mix( c, c * ( dot( c2, vec3( .333 ) ) / max( .04, dot( texture( uCol, vec3( uv, lay ), 9. ).rgb, vec3( .333 ) ) ) ), .55 ); // second scale hides tiling
  float r = arm.g, wetK = uWet;
  if ( L == 0. ) {
    c = mix( c, vec3( dot( c, vec3( .333 ) ) ), .5 ) * ( .72 + big * .55 ); c *= mix( vec3( 1. ), vec3( 1.25, 1.12, .95 ), smoothstep( .95, .5, wt.b ) ); // dusty edges
    c *= 1. - .25 * smoothstep( .55, .62, vn( w * .09 + 40. ) ); // resurfaced patches
  } else if ( L == 1. ) c *= ( .8 + big * .5 ) * 1.05; else if ( L == 2. ) { // open ground: cast slabs, small two-tone pavers or old cement, laid out in plots that change on a joint line
    float pw = max( fwidth( w.x ), fwidth( w.y ) ), z_ = h21( floor( w / 42. ) + 3. ), S = z_ < .48 ? 3. : z_ < .8 ? .6 : 1.5, jw = z_ < .48 ? .016 : z_ < .8 ? .008 : .012; vec2 ce = floor( w / S ), f = fract( w / S ) * S, e2 = min( f, S - f ); float e = min( e2.x, e2.y ), h = h21( ce + 11. );
    float j = ( 1. - smoothstep( jw, jw + max( pw, .004 ), e ) ) * clamp( jw * 3.5 / pw, 0., 1. );
    float tl_ = dot( c, vec3( .333 ) ) / max( .04, dot( texture( uCol, vec3( uv, lay ), 9. ).rgb, vec3( .333 ) ) );
    vec3 g8 = texture( uCol, vec3( w * .13, 8. ) ).rgb; float gl = dot( g8, vec3( .333 ) );
    vec3 b = z_ < .48 ? vec3( .33, .315, .285 ) : z_ < .8 ? mix( vec3( .36, .33, .3 ), vec3( .34, .17, .12 ), step( .5, fract( ( ce.x + ce.y ) * .5 ) ) * step( .15, fract( floor( ce.x / 5. ) * .5 ) + fract( floor( ce.y / 5. ) * .5 ) ) ) : vec3( .27, .255, .225 );
    c = b * mix( 1., tl_, .85 ) * ( .8 + .36 * h * clamp( S * .5 / pw, 0., 1. ) ) * mix( .72, 1.18, big ) * mix( .7, 1.25, smoothstep( .15, .6, gl ) );
    if ( S > 1. && h > .88 ) c *= vec3( .7, .72, .76 ); // a slab that was dug up and relaid
    float cr = abs( fbm( w * .42 + fbm( w * 1.6 ) * .55 ) - .47 ), ck = S > 1. ? ( 1. - smoothstep( .0015, .0045 + pw * .12, cr ) ) * smoothstep( .45, .62, big + mid * .15 ) * clamp( .03 / pw, 0., 1. ) : 0.;
    vec2 oc = floor( w / 5. ), of = fract( w / 5. ) - .5 - ( vec2( h21( oc ), h21( oc + 4. ) ) - .5 ) * .5; float oil = step( .68, h21( oc + 9. ) ) * smoothstep( .13, .03, length( of ) + ( mid - .5 ) * .16 );
    float damp = smoothstep( .3, .75, wt.a + ( mid - .5 ) * .3 ), moss = smoothstep( .05, .0, e ) * clamp( .12 / pw, 0., 1. ) * smoothstep( .5, .7, fbm( w * .7 + 30. ) );
    c = mix( c, c * vec3( .42, .4, .4 ), oil * .8 ); c *= 1. - .34 * damp; c = mix( c, vec3( .1, .12, .045 ), moss * .55 ); c *= 1. - .72 * max( j, ck * .8 );
    r = mix( mix( .82, .95, gl ), .4, oil * .7 );
    vec2 sd = e2.x < e2.y ? vec2( f.x < S * .5 ? 1. : -1., 0. ) : vec2( 0., f.y < S * .5 ? 1. : -1. ); n.xy = n.xy * .8 - vec2( sd.x, -sd.y ) * smoothstep( jw + .03, jw, e ) * .55 * clamp( .03 / pw, 0., 1. ) + ( vec2( h21( ce + 2. ), h21( ce + 5. ) ) - .5 ) * .035;
    vec2 dc = floor( w / 12. ), df = ( fract( w / 12. ) - .25 - .5 * vec2( h21( dc + 1. ), h21( dc + 2. ) ) ) * 12.; if ( h21( dc + 7. ) > .62 && max( abs( df.x ), abs( df.y ) ) < .36 ) { float rim = step( .3, max( abs( df.x ), abs( df.y ) ) ), slot = step( .5, fract( df.x * 13. ) ) * step( abs( df.y ), .25 ); c = mix( mix( vec3( .11, .1, .095 ), vec3( .008 ), slot * ( 1. - rim ) ), vec3( .2 ), rim ); r = .5; } // drain covers
  }
  else if ( L == 3. ) { c = mix( c, c.grb, .22 ) * mix( vec3( .95, 1.25, .5 ), vec3( 1.5, 1.2, .7 ), smoothstep( .5, .72, big ) ) * 1.25; c = mix( c, c * vec3( .7, 1.15, .6 ), uWet * .7 ); r = .95; }
  else if ( L == 4. ) c = c * vec3( 1.15, .95, .78 ) * ( .8 + mid * .5 ); else if ( L == 5. ) c = mix( vec3( .2, .17, .15 ), vec3( .34, .29, .25 ), h21( floor( w * 9. ) ) );
  else if ( L == 6. ) c *= vec3( 1.12, 1.02, .92 ) * ( .85 + big * .4 );
  else if ( L == 7. ) { // pools and tanks: tiled floor seen through moving water, with bright ripple lines on it
    vec2 rf = vec2( vn( w * 1.7 + uTime * .55 ), vn( w * 1.7 + 19. - uTime * .47 ) ) - .5; float pw = max( fwidth( w.x ), fwidth( w.y ) ), ln = smoothstep( .16, .1, abs( fract( ( w.x + rf.x * .25 ) / 2.5 ) - .5 ) * 2.5 ), tg = step( .93, max( fract( ( w.x + rf.x * .2 ) * 3. ), fract( ( w.y + rf.y * .2 ) * 3. ) ) ) * clamp( .05 / pw, 0., 1. );
    float ca = 1. - abs( vn( w * 1.3 + rf * 1.6 + uTime * .3 ) * 2. - 1. ); c = mix( vec3( .025, .15, .19 ), vec3( .045, .21, .24 ), big ) * ( 1. - .16 * tg ); c = mix( c, vec3( .02, .09, .2 ), ln * .7 ); c += vec3( .2, .34, .32 ) * pow( clamp( ca, 0., 1. ), 9. ) * .32 * ( 1. - uNight * .8 );
    n = vec3( rf * .12, 1. ); r = .1; arm.r = .32; }
  else if ( L == 8. ) { float s = step( .5, fract( ( abs( N.x ) > abs( N.z ) || abs( N.y ) > .5 ? vK : vK ) / 1.6 ) ); c = mix( vec3( .035 ), vec3( .8, .55, .05 ), s ) * ( .55 + mid * .8 ) + mid * .05; r = .7; } // black and yellow kerb stones
  float road = L == 0. ? 1. : 0., pud = smoothstep( .5, .6, fbm( w * .16 + 3. ) - ( 1. - uWet ) * .35 ) * step( .5, N.y ) * ( L == 3. || L == 4. ? .3 : 1. );
  c *= 1. - .42 * uWet * ( .4 + .6 * road ); r = mix( r, mix( .34, .06, pud ), clamp( uWet * 1.25, 0., 1. ) * ( L == 3. ? .4 : 1. ) );
  vec2 rip = vec2( 0. );
  if ( uRain > .1 && N.y > .5 ) for ( int i = 0; i < 2; i++ ) { vec2 g = w * ( 2.6 + float( i ) ) + float( i ) * 5.3, ic = floor( g ), fc = fract( g ) - .5; float hh = h21( ic ), tt = fract( uTime * 1.3 + hh ), d = length( fc - ( vec2( hh, fract( hh * 7. ) ) - .5 ) * .5 ); rip += normalize( fc + 1e-4 ) * sin( ( d - tt * .5 ) * 42. ) * smoothstep( .1, 0., abs( d - tt * .5 ) ) * ( 1. - tt ); }
  float fadeN = 1. - smoothstep( 40., 160., length( cameraPosition - vWP ) );
  vec2 nn = n.xy * mix( 1., .12, pud * uWet ) * fadeN * ( L == 3. ? 1.2 : .9 ) + rip * .16 * fadeN * ( .35 + pud );
  sN = N.y > .5 ? normalize( vec3( nn.x, 1., -nn.y ) ) : N;
  diffuseColor.rgb = c; sRough = r; sMetal = 0.; sAO = arm.r * ( 1. - wt.a * .5 ) * mix( .62, 1., hgt );
  if ( uReflP.x > .0 && N.y > .5 ) { float g = clamp( uWet * 1.4, 0., 1. ) * mix( .5, 1., pud ) * ( L == 3. || L == 4. ? .15 : 1. ); sRef = g * uReflP.x; sRefC = mirror( sN.xz * vec2( .05, .09 ), mix( 3.4, .3, pud ) ); }
}`;

export function buildCity(city, mask, tex, sign) {
  const root = new THREE.Group(), tiles = new Map(), T = city.tileSize, tkey = (x, z) => Math.floor(x / T) + ',' + Math.floor(z / T);
  const arr = { ...tex, uSign: { value: sign } }, samplers = 'uniform highp sampler2DArray uCol, uNrm, uArm; uniform sampler2D uSign;';
  const bMat = cityMat(new THREE.MeshStandardMaterial(), { key: 'bld', uniforms: arr, vPars: 'attribute vec4 aB; attribute vec3 aC; varying vec4 vB; varying vec3 vC; varying vec2 vU;', vBody: 'vB = aB / vec4( 1., 2048., 64., 256. ); vC = aC; vU = uv;', fPars: samplers + 'varying vec4 vB; varying vec3 vC; varying vec2 vU;' + SHOP, surface: FACADE, lampOut: 1.6 });
  const gMat = cityMat(new THREE.MeshStandardMaterial(), { key: 'gnd', uniforms: arr, vPars: 'attribute vec2 aL; varying float vL, vK;', vBody: 'vL = aL.x; vK = aL.y;', fPars: samplers + 'varying float vL, vK;', surface: GROUND });
  const mMat = cityMat(new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, transparent: true, depthWrite: false }), { key: 'mark', vPars: 'attribute float aY; varying float vY;', vBody: 'vY = aY;', fPars: 'varying float vY;', surface: `float w_ = fbm( vWP.xz * 2.3 ); diffuseColor = vec4( mix( vec3( .74, .73, .7 ), vec3( .78, .5, .08 ), vY ) * ( .75 + .3 * w_ ), smoothstep( .74, .5, w_ ) * .92 ); sRough = mix( .75, .2, uWet ); sN = vec3( 0., 1., 0. );` });
  Object.assign(root, { bMat, gMat });

  // ---------- ground ----------
  const LN = { road: 0, paving: 1, concrete: 2, grass: 3, sand: 4, rail: 5, promenade: 6, water: 7 };
  for (const t of city.tiles) {
    const p = [], n = [], a = [], idx = [], put = (x, y, z, nx, ny, nz, l, k) => { p.push(x, y, z); n.push(nx, ny, nz); a.push(l, k); return p.length / 3 - 1; };
    for (const k in t.l) { const { v, i } = t.l[k], b = p.length / 3, y = k === 'road' ? 0 : k === 'rail' ? 0.05 : 0.15; for (let q = 0; q < v.length; q += 2) put(t.x + v[q] / 100, y, t.z + v[q + 1] / 100, 0, 1, 0, LN[k], 0); for (let q = 0; q < i.length; q += 3) { const A = v[i[q] * 2], B = v[i[q] * 2 + 1], cr = (v[i[q + 1] * 2] - A) * (v[i[q + 2] * 2 + 1] - B) - (v[i[q + 1] * 2 + 1] - B) * (v[i[q + 2] * 2] - A); if (cr < 0) idx.push(b + i[q], b + i[q + 1], b + i[q + 2]); else idx.push(b + i[q], b + i[q + 2], b + i[q + 1]); } }
    for (const [ax, az, bx, bz] of t.k) { // kerb stones: face towards the road plus a painted top strip
      const l = Math.hypot(bx - ax, bz - az), nx = (bz - az) / l, nz = -(bx - ax) / l, y = 0.19, w = 0.16, k0 = Math.abs(bx - ax) > Math.abs(bz - az) ? ax : az, k1 = Math.abs(bx - ax) > Math.abs(bz - az) ? bx : bz;
      let A = put(ax, 0, az, -nx, 0, -nz, 8, k0), B = put(bx, 0, bz, -nx, 0, -nz, 8, k1), C = put(bx, y, bz, -nx, 0, -nz, 8, k1), D = put(ax, y, az, -nx, 0, -nz, 8, k0); idx.push(A, B, C, A, C, D);
      A = put(ax, y, az, 0, 1, 0, 8, k0); B = put(bx, y, bz, 0, 1, 0, 8, k1); C = put(bx + nx * w, y, bz + nz * w, 0, 1, 0, 8, k1); D = put(ax + nx * w, y, az + nz * w, 0, 1, 0, 8, k0); idx.push(A, B, C, A, C, D);
    }
    const m = packed(p, n, { aL: new THREE.Float32BufferAttribute(a, 2) }, idx, gMat); m.receiveShadow = true; m.layers.set(1); root.add(m);
    const tl = { x: t.x + T / 2, z: t.z + T / 2, ground: m, far: null, near: null, marks: null }; tiles.set(tkey(t.x + 1, t.z + 1), tl);
    if (t.m.length) {
      const mp = [], my = [], mi = []; for (const [x, z, dx, dz, l, w, ty] of t.m) { const b = mp.length / 3, h = w / 2; for (const [s, o] of [[0, -h], [l, -h], [l, h], [0, h]]) { mp.push(x + dx * s - dz * o, 0.012, z + dz * s + dx * o); my.push(ty); } mi.push(b, b + 2, b + 1, b, b + 3, b + 2); }
      tl.marks = packed(mp, mp.map((_, i) => (i % 3 === 1 ? 1 : 0)), { aY: new THREE.Float32BufferAttribute(my, 1) }, mi, mMat); tl.marks.receiveShadow = true; tl.marks.layers.set(1); root.add(tl.marks);
    }
  }

  // ---------- buildings ----------
  const bufs = new Map(), getB = (x, z) => { const k = tkey(x, z); if (!bufs.has(k)) bufs.set(k, { far: new Buf(), near: new Buf() }); return bufs.get(k); };
  const white = new THREE.Color(0xffffff), tankC = new THREE.Color(0x0b0b0c), dark = new THREE.Color(0x2a2a2c);
  for (const b of city.buildings) {
    if (b.lm === 'gateway') continue;
    let r = b.r, A = 0; for (let i = 0; i < r.length; i++) { const q = r[(i + 1) % r.length]; A += r[i][0] * q[1] - q[0] * r[i][1]; }
    if (A < 0) r = r.slice().reverse(); // outward normal of edge (dx,dz) is (dz,-dx)
    const n = r.length, cx = r.reduce((s, p) => s + p[0], 0) / n, cz = r.reduce((s, p) => s + p[1], 0) / n, { far, near } = getB(cx, cz);
    const st = ST[b.s], pal = { taj: [0xb9b3a6], csmt: [0xd6a066], bmc: [0xb89468], museum: [0x9a8f80], gpo: [0x9c8a6c], wrhq: [0xa9a49a] }[b.lm] || PAL[b.s], col = new THREE.Color(pal[Math.floor(b.u * pal.length * 0.999)]).multiplyScalar(0.72), seed = b.u, H = b.h, stone = b.s === 'gothic' || (b.s === 'neo' && seed < 0.5), pl = seed * 0.9 + (stone ? 1.05 : 0);
    const area = Math.abs(A / 2), base = b.s === 'canopy' ? H - 1.2 : 0, par = b.s === 'canopy' ? 0 : H > 7 ? 0.9 : 0.25;
    const wall = (R, flip) => { for (let i = 0; i < R.length; i++) {
      const a = R[i], c = R[(i + 1) % R.length], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.05) continue;
      const s = flip ? -1 : 1, nx = (dz / l) * s, nz = (-dx / l) * s, bays = Math.max(1, Math.round(l / (b.s === 'modern' ? 3.6 : b.s === 'deco' ? 3.5 : 2.9))), bw = l / bays, off = Math.floor(rnd(a[0] + a[1]) * 50);
      const v = (x, y, z, u) => far.v(x, y, z, nx, 0, nz, u, y, st, b.lm ? seed + 10 : seed, H, bw, col), q = [v(a[0], base, a[1], off), v(a[0], H, a[1], off), v(c[0], H, c[1], off + bays), v(c[0], base, c[1], off + bays)]; if (flip) q.reverse(); far.quad(...q);
      if (par > 0.3) { const w = (x, y, z) => far.v(x, y, z, -nx, 0, -nz, 0, y, PLAIN, pl, 0, 3, col), t = [w(a[0], H - par, a[1]), w(c[0], H - par, c[1]), w(c[0], H, c[1]), w(a[0], H, a[1])]; if (flip) t.reverse(); far.quad(...t); }
    } };
    wall(r, false); const holes = (b.o || []).map((h) => { let s = 0; h.forEach((p, i) => { const q = h[(i + 1) % h.length]; s += p[0] * q[1] - q[0] * p[1]; }); return s < 0 ? h.slice().reverse() : h; }); holes.forEach((h) => wall(h, true));
    const sh = r.map((p) => new THREE.Vector2(...p)), hs = holes.map((h) => h.map((p) => new THREE.Vector2(...p))), tri = THREE.ShapeUtils.triangulateShape(sh, hs), all = sh.concat(...hs), top = b.s === 'canopy' ? H : H - par, id = all.map((p) => far.v(p.x, top, p.y, 0, 1, 0, p.x, p.y, b.s === 'canopy' ? 5 : ROOF, seed, 0, 3, b.s === 'canopy' ? col : white));
    for (const [i, j, k] of tri) { const u = all[i], v = all[j], w = all[k]; if ((v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x) < 0) far.i.push(id[i], id[j], id[k]); else far.i.push(id[i], id[k], id[j]); }
    if (b.s === 'canopy' || H < 5) continue;

    // projecting ledges (chajjas, cornices, slab edges) with mitred corners: this is what catches the light
    const trim = col.clone().multiplyScalar(stone ? 1.12 : 1.18);
    const ledge = (y, d, t, B = near, c = trim) => { const off = r.map((p, i) => { const a = r[(i + n - 1) % n], e = r[(i + 1) % n]; let ax = p[0] - a[0], az = p[1] - a[1], bx = e[0] - p[0], bz = e[1] - p[1]; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; let mx = az / la + bz / lb, mz = -ax / la - bx / lb; const k = Math.max(0.4, (mx * mx + mz * mz) / 2); return [p[0] + (mx / k) * d, p[1] + (mz / k) * d]; });
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = r[i], c0 = r[j], A2 = off[i], C2 = off[j]; if (Math.hypot(c0[0] - a[0], c0[1] - a[1]) < 1.2) continue;
        B.face([[C2[0], y, C2[1]], [A2[0], y, A2[1]], [A2[0], y + t, A2[1]], [C2[0], y + t, C2[1]]], PLAIN, pl, c); B.face([[C2[0], y + t, C2[1]], [A2[0], y + t, A2[1]], [a[0], y + t, a[1]], [c0[0], y + t, c0[1]]], PLAIN, pl, c); B.face([[A2[0], y, A2[1]], [C2[0], y, C2[1]], [c0[0], y, c0[1]], [a[0], y, a[1]]], PLAIN, pl, c); } };
    const floors = Math.floor((H - GH - 0.5) / FH);
    if (n < 70) {
      ledge(H - 0.12, 0.22, 0.24, far); if (floors >= 1) ledge(GH - 0.16, b.s === 'modern' ? 0.3 : 0.85, 0.16);
      if (b.s === 'deco') for (let f = 1; f <= floors; f++) ledge(GH + f * FH - 0.42, 0.55, 0.14);
      if (b.s === 'gothic' || b.s === 'neo') { ledge(H - 1.1, 0.4, 0.3); if (floors > 1) ledge(GH + (floors - 1) * FH - 0.1, 0.24, 0.22); }
      if (b.s === 'modern' && seed >= 0.55) for (let f = 1; f <= Math.min(floors, 30); f++) ledge(GH + f * FH - 0.14, 0.4, 0.28);
      if (b.s === 'colonial' && floors > 1) ledge(GH + (floors - 1) * FH - 0.12, 0.3, 0.14);
    }
    for (let i = 0; i < n; i++) { // balconies and window air-conditioners
      const a = r[i], c = r[(i + 1) % n], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 5 || b.s === 'modern') continue;
      const ux = dx / l, uz = dz / l, nx = uz, nz = -ux, bays = Math.max(1, Math.round(l / (b.s === 'deco' ? 3.5 : 2.9))), bw = l / bays, rot = Math.atan2(uz, ux);
      for (let f = 0; f < Math.min(floors, 7); f++) for (let k = 0; k < bays; k++) {
        const q = rnd(seed * 977 + i * 31 + k * 7.7 + f * 3.1), x = a[0] + ux * (k + 0.5) * bw, z = a[1] + uz * (k + 0.5) * bw, y = GH + f * FH;
        const bal = b.s === 'deco' ? rnd(seed * 55 + i * 9 + k) > 0.62 : b.s === 'colonial' ? rnd(seed * 71 + i * 5 + k) > 0.66 : false;
        if (bal) { const w = bw * 0.92, d = 1.05, X = x + nx * d * 0.5, Z = z + nz * d * 0.5; near.box(X, y - 0.05, Z, w, 0.14, d, PLAIN, pl, trim, rot); if (b.s === 'deco') { near.box(x + nx * d, y + 0.09, z + nz * d, w, 0.82, 0.12, PLAIN, pl, trim, rot); for (const s of [-1, 1]) near.box(X + ux * s * (w / 2 - 0.06), y + 0.09, Z + uz * s * (w / 2 - 0.06), 0.12, 0.82, d, PLAIN, pl, trim, rot); } else { near.box(x + nx * d, y + 0.92, z + nz * d, w, 0.07, 0.07, TANK, 0, dark, rot); for (let s = 0; s <= 8; s++) near.box(x + nx * d + ux * (s / 8 - 0.5) * w * 0.98, y + 0.09, z + nz * d + uz * (s / 8 - 0.5) * w * 0.98, 0.035, 0.84, 0.035, TANK, 0, dark, rot); } }
        else if (q > 0.87 && !b.lm) near.box(x + nx * 0.22 + ux * 0.35, y + 0.42, z + nz * 0.22 + uz * 0.35, 0.8, 0.52, 0.42, PLAIN, 0.4, white, rot);
      }
    }
    if (area > 60) { // terrace life: water tanks, stair heads, dishes
      const e = r[0], f = r[1], rot = Math.atan2(f[1] - e[1], f[0] - e[0]), y = H - par, k = Math.min(5, 1 + Math.floor(area / 260)), inside = (x, z) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
      if (inside(cx, cz)) far.box(cx, y, cz, 3.4, 2.7, 4.2, PLAIN, pl, col, rot);
      for (let i = 0; i < k * 2; i++) { const p = r[Math.floor(rnd(seed * 31 + i) * n)], m = 0.25 + rnd(seed * 17 + i * 3) * 0.45, x = p[0] + (cx - p[0]) * m, z = p[1] + (cz - p[1]) * m; if (!inside(x, z)) continue; if (rnd(seed + i * 9) < 0.72) { near.box(x, y, z, 1.5, 0.5, 1.5, PLAIN, pl, col, rot); near.lathe(x, y + 0.5, z, [[0.68, 0], [0.7, 0.2], [0.66, 0.42], [0.7, 0.62], [0.66, 0.84], [0.68, 1.05], [0.3, 1.32], [0.28, 1.42], [0, 1.44]], 10, TANK, 0, rnd(seed + i) < 0.8 ? tankC : new THREE.Color(0xb8c4cc)); } else near.box(x, y, z, 1.1, 0.8, 0.9, PLAIN, 0.3, white, rot); }
    }
  }
  root.addSolid = (fn, x, z) => { const g = getB(x, z); fn(g.far, g.near); }; // landmarks draw into the same buffers
  root.finish = () => {
    for (const [k, { far, near }] of bufs) {
      const t = tiles.get(k) || { x: (+k.split(',')[0] + 0.5) * T, z: (+k.split(',')[1] + 0.5) * T }; tiles.set(k, t);
      for (const [nm, B] of [['far', far], ['near', near]]) if (B.count) { const m = B.mesh(bMat); m.castShadow = m.receiveShadow = true; t[nm] = m; root.add(m); }
    }
    bufs.clear();
  };
  root.buildingBuffers = bufs;

  // ---------- sea ----------
  const wn = { uWN: { value: waterNormals() } };
  const wMat = cityMat(new THREE.MeshStandardMaterial({ color: 0x0c2f36, roughness: 0.08, metalness: 0 }), { key: 'sea', uniforms: wn, fPars: 'uniform sampler2D uWN;', surface: `
    vec2 w = vWP.xz; float d = length( cameraPosition - vWP ), ft = 1. / ( 1. + d * .0045 );
    vec2 n = ( texture2D( uWN, w * .045 + uTime * vec2( .011, .007 ) ).xy - .5 ) + ( texture2D( uWN, w * .13 - uTime * vec2( .017, -.02 ) ).xy - .5 ) * .7 + ( texture2D( uWN, w * .011 + uTime * .003 ).xy - .5 ) * 1.3;
    sN = normalize( vec3( n.x * ft * ( .8 + uRain * .5 ), 1., n.y * ft * ( .8 + uRain * .5 ) ) );
    float inW = step( uWorldRect.x, w.x ) * step( uWorldRect.y, w.y ) * step( w.x, uWorldRect.x + uWorldRect.z ) * step( w.y, uWorldRect.y + uWorldRect.w ), land = worldTex( w ).g * inW;
    float foam = smoothstep( .12, .5, land + ( fbm( w * .55 + uTime * .16 ) - .5 ) * .35 + sin( uTime * .7 + land * 14. ) * .05 ) * smoothstep( .35, .7, fbm( w * 1.6 - uTime * .22 ) );
    diffuseColor.rgb = mix( mix( vec3( .012, .05, .06 ), vec3( .05, .13, .11 ), smoothstep( 0., .5, land ) ), vec3( .78 ), foam * .75 ); sRough = mix( mix( .07, .22, smoothstep( 60., 900., d ) ), .9, foam ); sMetal = 0.;
    if ( uReflP.y > 0. ) { sRef = uReflP.y * ( 1. - foam ) * smoothstep( 700., 250., d ); sRefC = mirror( sN.xz * vec2( .07, .16 ) / ( 1. + d * .01 ), 1.2 ); }` });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), wMat); sea.rotation.x = -Math.PI / 2; sea.position.y = -2.4; sea.receiveShadow = true; sea.layers.set(1); root.add(sea);

  // ---------- sea wall ----------
  const wb = new Buf(), sc = new THREE.Color(0x8d877c), sc2 = new THREE.Color(0xc9bfae);
  for (const line of city.coast) for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.1) continue;
    const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l, w = 0.55, y = 0.62; // sea lies on the right of an OSM coastline
    const s = [[a[0] + nx * 0.2, a[1] + nz * 0.2], [b[0] + nx * 0.2, b[1] + nz * 0.2]], q = [[a[0] - nx * w, a[1] - nz * w], [b[0] - nx * w, b[1] - nz * w]];
    wb.face([[s[1][0], -4, s[1][1]], [s[0][0], -4, s[0][1]], [s[0][0], y, s[0][1]], [s[1][0], y, s[1][1]]], PLAIN, 1.5, sc);
    wb.face([[q[0][0], 0, q[0][1]], [q[1][0], 0, q[1][1]], [q[1][0], y, q[1][1]], [q[0][0], y, q[0][1]]], PLAIN, 0.4, sc2);
    wb.face([[q[0][0], y, q[0][1]], [q[1][0], y, q[1][1]], [s[1][0], y, s[1][1]], [s[0][0], y, s[0][1]]], PLAIN, 0.4, sc2);
  }
  const wm = wb.mesh(bMat); wm.receiveShadow = wm.castShadow = true; root.add(wm);
  // rails
  const rb = new Buf(), steel = new THREE.Color(0x5a5048);
  for (const l of city.rails) for (let i = 0; i + 1 < l.length; i++) { const a = l[i], b = l[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.2) continue; const rot = Math.atan2(b[1] - a[1], b[0] - a[0]), ox = -(b[1] - a[1]) / L, oz = (b[0] - a[0]) / L; for (const s of [-0.84, 0.84]) rb.box((a[0] + b[0]) / 2 + ox * s, 0.05, (a[1] + b[1]) / 2 + oz * s, L, 0.16, 0.08, TANK, 0, steel, rot); }
  if (rb.count) root.add(rb.mesh(bMat));

  root.cull = (cam, view) => { for (const t of tiles.values()) { const d = Math.max(0, Math.hypot(t.x - cam.x, t.z - cam.z) - 180); if (t.ground) t.ground.visible = d < view; if (t.far) t.far.visible = d < view; if (t.near) { t.near.visible = d < 300; t.near.castShadow = d < 110; } if (t.marks) t.marks.visible = d < 380; } };
  root.tiles = tiles; root.Buf = Buf; root.styles = { ST, PLAIN, ROOF, TANK };
  return root;
}
