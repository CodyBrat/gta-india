// Renderer, post-processing, sky/time-of-day and the shared material system.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';
import { softShadows, Mirror, Volumetrics } from './fx.js';

export const QUALITY = {
  low: { px: 0.8, cascades: 2, map: 1024, far: 160, ao: false, msaa: 0, bloom: true, view: 700, traffic: 26, peds: 50 },
  medium: { px: 1, cascades: 3, map: 1536, far: 260, ao: true, msaa: 2, bloom: true, vol: true, blur: true, view: 1100, traffic: 40, peds: 90 },
  high: { px: 1.4, cascades: 3, map: 2048, far: 420, ao: true, msaa: 4, bloom: true, vol: true, blur: true, soft: true, mirror: true, pom: true, view: 1700, traffic: 56, peds: 140 },
  ultra: { px: 2, cascades: 4, map: 2048, far: 600, ao: true, msaa: 4, bloom: true, vol: true, blur: true, soft: true, mirror: true, pom: true, view: 2600, traffic: 70, peds: 200 },
};

// Uniforms shared by every lit material in the city.
export const G = {
  uTime: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 }, uNight: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uFogCol: { value: new THREE.Color(0.7, 0.75, 0.8) }, uFogD: { value: 0.0006 }, uGlow: { value: 0 },
  uLampCol: { value: new THREE.Color(1.0, 0.56, 0.2) },
  uWorld: { value: null }, uWorldRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  uRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflP: { value: new THREE.Vector3(0, 0, 0) }, uPom: { value: 0 }, // reflection strength: street, sea, mirror height
  uHead: { value: new THREE.Vector4(0, 0, 0, 0) }, uHeadDir: { value: new THREE.Vector4(0, 0, 1, 0) },
};

const VERT_PARS = `varying vec3 vWP; varying vec3 vWN;`;
const VERT_BODY = `
  vec4 wp_ = vec4( transformed, 1.0 ); vec3 wn_ = objectNormal;
  #ifdef USE_INSTANCING
    wp_ = instanceMatrix * wp_; wn_ = mat3( instanceMatrix ) * wn_;
  #endif
  vWP = ( modelMatrix * wp_ ).xyz; vWN = mat3( modelMatrix ) * wn_;`;
// A single broken pixel (not-a-number or infinity) is spread by the glow into a huge black block, so every stage checks for it.
// The exponent bits are tested directly because compilers are free to optimise isnan() away. ?raw switches the material check off for tools/nan.mjs.
export const GLSL_OK = `
  bool bad( vec3 c ){ uvec3 b = floatBitsToUint( c ) & 0x7f800000u; return b.x == 0x7f800000u || b.y == 0x7f800000u || b.z == 0x7f800000u; }`;
const RAW = new URLSearchParams(location.search).has('raw'), rawKeys = (window.rawKeys = []);
export const GLSL_NOISE = `
  float h21( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
  float vn( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f*f*(3.-2.*f); return mix( mix( h21(i), h21(i+vec2(1,0)), f.x ), mix( h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x ), f.y ); }
  float fbm( vec2 p ){ return vn(p)*.5 + vn(p*2.03+7.1)*.27 + vn(p*4.1+3.7)*.15 + vn(p*8.3)*.08; }`;
const FRAG_PARS = `
  varying vec3 vWP; varying vec3 vWN;
  uniform float uTime, uWet, uRain, uNight, uFogD, uGlow; uniform vec3 uSunDir, uSunCol, uFogCol, uLampCol;
  uniform sampler2D uWorld; uniform vec4 uWorldRect, uHead, uHeadDir;
  uniform sampler2D uRefl; uniform mat4 uReflM; uniform vec3 uReflP; uniform float uPom;
  vec3 sN; vec3 sEmi; float sRough, sMetal, sAO; vec3 sSkin = vec3( 0. ), sRefC = vec3( 0. ); float sTrans = 0., sRef = 0.;
  vec3 mirror( vec2 off, float lod ){ vec4 q = uReflM * vec4( vWP.x, uReflP.z, vWP.z, 1. ); return textureLod( uRefl, q.xy / q.w + off, lod ).rgb; }
  ${GLSL_NOISE}
  ${GLSL_OK}
  vec4 worldTex( vec2 xz ){ return texture2D( uWorld, ( xz - uWorldRect.xy ) / uWorldRect.zw ); }`;

export const ctx = { csm: null, renderer: null, scene: null, camera: null };

/**
 * Adds the shared city look to a MeshStandardMaterial.
 * `surface` is GLSL run after the albedo is known; it may write diffuseColor, sN (world normal), sRough, sMetal, sAO, sEmi.
 */
export function cityMat(mat, { vPars = '', vBody = '', vPos = '', fPars = '', surface = '', uniforms = {}, key = '', lampOut = 0 } = {}) {
  ctx.csm.setupMaterial(mat);
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    base(s, r);
    Object.assign(s.uniforms, G, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}\n${vPars}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vPos}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}\n${vBody}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}\n${fPars}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #include <metalnessmap_fragment>
        sN = normalize( vWN ) * ( gl_FrontFacing ? 1. : -1. ); sEmi = vec3( 0. ); sAO = 1.; sRough = roughnessFactor; sMetal = metalnessFactor;
        ${surface}
        roughnessFactor = sRough; metalnessFactor = sMetal;`)
      .replace('\t#include <metalnessmap_fragment>\n', '')
      // subsurface scattering: light creeps round the edge of skin, reddest furthest in, and passes through leaves from behind
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        void RE_Sss( const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 C, const in PhysicalMaterial M, inout ReflectedLight R ) {
          RE_Direct_Physical( L, P, N, V, C, M, R );
          if ( sSkin.r > 0. ) { float n_ = dot( N, L.direction ); vec3 w_ = max( ( n_ + sSkin ) / ( 1. + sSkin ), 0. ) - max( n_, 0. ); R.directDiffuse += L.color * w_ * M.diffuseColor * RECIPROCAL_PI * vec3( 1., .55, .42 ); }
          if ( sTrans > 0. ) R.directDiffuse += L.color * M.diffuseColor * vec3( 1.15, 1.25, .45 ) * sTrans * ( .25 * max( -dot( N, L.direction ), 0. ) + pow( max( dot( V, -L.direction ), 0. ), 4. ) ) * RECIPROCAL_PI;
        }
        #undef RE_Direct
        #define RE_Direct RE_Sss`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n#ifndef USE_NORMALMAP_TANGENTSPACE\n normal = normalize( ( viewMatrix * vec4( sN, 0. ) ).xyz );\n#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += sEmi;
        { // baked street-light pools, so two thousand lamps cost a single texture read
          float l_ = worldTex( vWP.xz + sN.xz * ${lampOut.toFixed(1)} ).r * exp( -max( vWP.y - 2.5, 0. ) * .17 );
          totalEmissiveRadiance += diffuseColor.rgb * uLampCol * l_ * uNight * 3.4 * ( 1. - sMetal * .6 );
          vec3 h_ = vWP - vec3( uHead.x, .7, uHead.y ); float d_ = length( h_ ); // player headlights
          float c_ = dot( h_ / max( d_, .01 ), normalize( vec3( uHeadDir.x, -.05, uHeadDir.z ) ) );
          totalEmissiveRadiance += diffuseColor.rgb * vec3( 1., .93, .78 ) * uHead.w * smoothstep( .86, .985, c_ ) * smoothstep( 58., 4., d_ ) * 5. / ( 1. + d_ * .12 );
        }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= sAO; reflectedLight.indirectSpecular *= sAO; if ( sRef > .001 ) { float f_ = pow( 1. - clamp( dot( normalize( cameraPosition - vWP ), sN ), 0., 1. ), 5. ); reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, sRefC * ( .045 + .955 * f_ ), sRef ); }`)
      .replace('#include <fog_fragment>', `{
          vec3 v_ = vWP - cameraPosition; float d_ = length( v_ ); v_ /= d_;
          float f_ = 1. - exp( -d_ * uFogD * mix( 1.25, .45, clamp( vWP.y / 120., 0., 1. ) ) );
          float s_ = pow( max( dot( v_, uSunDir ), 0. ), 6. );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, uFogCol + uSunCol * s_ * uGlow, clamp( f_, 0., 1. ) );
          ${RAW ? `if ( bad( gl_FragColor.rgb ) ) { float w_ = bad( vWN ) || dot( vWN, vWN ) < 1e-12 ? 0. : bad( sN ) ? 1. : bad( diffuseColor.rgb ) ? 2. : bad( sEmi ) ? 3. : bad( vec3( sRough, sMetal, sAO ) ) ? 4. : bad( sRefC ) ? 5. : bad( reflectedLight.directDiffuse ) ? 6. : bad( reflectedLight.directSpecular ) ? 7. : bad( reflectedLight.indirectDiffuse ) ? 8. : bad( reflectedLight.indirectSpecular ) ? 9. : 10.; gl_FragColor.rgb = -1024. * vec3( 1. + w_, 1., 1. + ${rawKeys.push(key) - 1}. ); }` : 'gl_FragColor.rgb = bad( gl_FragColor.rgb ) ? uFogCol * .3 : clamp( gl_FragColor.rgb, 0., 400. );'}
        }`);
  };
  mat.customProgramCacheKey = () => 'city' + key + (mat.defines?.CSM_CASCADES || '');
  return mat;
}

// ---------- time of day ----------
export const TIMES = { // sky/env are target mean luminances; the HDRI is scaled to meet them
  sunset: { hdr: 'sunset', az: 205, sun: 4.4, col: 0xff9a52, env: 0.42, bg: 0.4, exp: 1.0, fogD: 0.00036, glow: 0.2, night: 0.3, wet: 0, rain: 0, soft: 0.03, vol: [0.036, 0.0012, 0.02], label: 'Golden hour' },
  night: { hdr: 'night', az: 215, sun: 0.22, col: 0x8fa8ff, env: 0.075, bg: 0.024, exp: 1.25, fogD: 0.0005, glow: 0, night: 1, wet: 0.4, rain: 0, soft: 0.04, vol: [0.006, 0.0042, 0.03], label: 'Night' },
  day: { hdr: 'day', az: 160, sun: 4.6, col: 0xfff0da, env: 0.62, bg: 0.6, exp: 0.82, fogD: 0.00022, glow: 0.05, night: 0, wet: 0, rain: 0, soft: 0.018, vol: [0.008, 0, 0], label: 'Afternoon' },
  monsoon: { hdr: 'overcast', az: 200, sun: 0.35, col: 0xc9d6e6, env: 0.4, bg: 0.36, exp: 0.95, fogD: 0.0011, glow: 0, night: 0.6, wet: 1, rain: 1, soft: 0.16, vol: [0.006, 0.0045, 0.03], label: 'Monsoon' },
};

// Finds the sun in an equirectangular HDRI, turns the sky so the sun sits at the wanted compass angle, and caps the
// disc so it does not light the scene twice (the directional light already provides it).
function prepareSky(tex, azDeg) {
  const { data, width: w, height: h } = tex.image, toF = THREE.DataUtils.fromHalfFloat, half = data instanceof Uint16Array;
  const val = (i) => (half ? toF(data[i]) : data[i]);
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < h * 0.52; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4, l = val(i) + val(i + 1) + val(i + 2); if (l > best) { best = l; bx = x; by = y; } }
  const want = Math.round((((azDeg / 360) + 0.5) % 1) * w), shift = (want - bx + w) % w, row = new data.constructor(w * 4);
  for (let y = 0; y < h; y++) { const o = y * w * 4; row.set(data.subarray(o, o + w * 4)); for (let x = 0; x < w; x++) { const d = o + ((x + shift) % w) * 4, s = x * 4; data[d] = row[s]; data[d + 1] = row[s + 1]; data[d + 2] = row[s + 2]; data[d + 3] = row[s + 3]; } }
  // measure the sky so every HDRI lands on the same exposure scale, whatever it was shot at
  let sum = 0, cnt = 0; const hz = [0, 0, 0]; let hc = 0;
  for (let y = 0; y < h * 0.5; y += 4) { const wgt = Math.cos((0.5 - y / h) * Math.PI); for (let x = 0; x < w; x += 4) { const i = (y * w + x) * 4, l = 0.2126 * val(i) + 0.7152 * val(i + 1) + 0.0722 * val(i + 2); sum += Math.min(l, 4) * wgt; cnt += wgt; if (y > h * 0.455 && y < h * 0.49) { for (let c = 0; c < 3; c++) hz[c] += Math.min(3, val(i + c)); hc++; } } }
  const mean = sum / cnt, F16 = THREE.DataUtils.toHalfFloat, capE = mean * 9, capB = mean * (azDeg === 215 ? 3.2 : 14), env = new data.constructor(data), ce = half ? F16(capE) : capE;
  for (let i = 0; i < env.length; i++) if (i % 4 !== 3) { if (env[i] > ce) env[i] = ce; const v = val(i); data[i] = half ? F16(capB * (1 - Math.exp(-v / capB))) : capB * (1 - Math.exp(-v / capB)); } // soft shoulder keeps the glow round the sun and moon smooth
  const et = tex.clone(); et.source = new THREE.TextureSource({ data: env, width: w, height: h }); et.needsUpdate = true;
  const phi = (want / w - 0.5) * Math.PI * 2, el = Math.max(0.13, (0.5 - by / h) * Math.PI);
  tex.needsUpdate = true;
  tex.mapping = et.mapping = THREE.EquirectangularReflectionMapping;
  return { bg: tex, env: et, mean, horizon: hz.map((v) => v / hc), dir: new THREE.Vector3(Math.cos(el) * Math.cos(phi), Math.sin(el), Math.cos(el) * Math.sin(phi)) };
}

const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); BLACK.needsUpdate = true;
const FinalShader = {
  uniforms: { tDiffuse: { value: null }, toneMappingExposure: { value: 1 }, uTime: { value: 0 }, uFade: { value: 0 }, tVol: { value: null }, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uBlur: { value: 0 }, uEye: { value: new THREE.Vector3() }, uObj: { value: new THREE.Vector4(0, -99, 0, 0) }, uWarm: { value: 0 }, uRes: { value: new THREE.Vector2() } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 1., 1. ); }`,
  fragmentShader: `
    #include <common>
    #include <tonemapping_pars_fragment>
    uniform sampler2D tDiffuse; uniform sampler2D tVol, tDepth; uniform mat4 uInv, uPrev; uniform vec4 uObj; uniform vec3 uEye; uniform float uTime, uFade, uBlur, uWarm; uniform vec2 uRes; varying vec2 vUv;
    ${GLSL_OK}
    vec3 rd( vec2 q ){ vec3 c = texture2D( tDiffuse, q ).rgb; if ( ! bad( c ) ) return c; vec3 s = vec3( 0. ); float n = 0.; vec2 t = 2. / vec2( textureSize( tDiffuse, 0 ) ); for ( int i = 0; i < 8; i++ ) { float a = float( i ) * .7854; c = texture2D( tDiffuse, q + vec2( cos( a ), sin( a ) ) * t ).rgb; if ( ! bad( c ) ) { s += c; n += 1.; } } return s / max( n, 1. ); }
    vec2 vel( vec2 uv ){ // how far this point of the world moved on screen since the last frame; whatever travels with the camera stays sharp
      vec4 w = uInv * vec4( vec3( uv, texture2D( tDepth, uv ).r ) * 2. - 1., 1. ); w /= w.w; vec4 p = uPrev * vec4( w.xyz, 1. ); vec2 v = ( uv - ( p.xy / p.w * .5 + .5 ) ) * uBlur; v *= smoothstep( uObj.w, uObj.w * 1.35, length( ( w.xyz - uObj.xyz ) * vec3( 1., .7, 1. ) ) ); float l = length( v ); return l > .035 ? v * .035 / l : v; }
    void main(){
      vec2 c = vUv - .5; float r2 = dot( c, c );
      vec3 col = vec3( 0. );
      vec2 v = uBlur > 0. ? vel( vUv ) : vec2( 0. );
      if ( dot( v, v ) > 4e-7 ) { float j = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), W = 0.; for ( int i = 0; i < 9; i++ ) { vec2 q = vUv + v * ( ( float( i ) + j ) / 9. - .5 ); float k = i == 4 ? 1. : step( 1e-7, dot( vel( q ), vel( q ) ) ); col += rd( q ) * k; W += k; } col /= W; }
      else col = rd( vUv );
      { // half-size light volume back to full size; samples from another depth are ignored so haze never smears over an edge
        vec4 w = uInv * vec4( vec3( vUv, texture2D( tDepth, vUv ).r ) * 2. - 1., 1. ); float L = min( distance( w.xyz / w.w, uEye ), 170. ), W = 1e-4; vec2 t = 1. / vec2( textureSize( tVol, 0 ) ); vec3 g = texture2D( tVol, vUv ).rgb * 1e-4;
        for ( int i = 0; i < 9; i++ ) { float a = float( i ) * .7854; vec4 s = texture2D( tVol, vUv + ( i == 8 ? vec2( 0. ) : vec2( cos( a ), sin( a ) ) * t * ( i % 2 == 0 ? 1.5 : 2.6 ) ) ); float k = exp( -abs( s.a - L ) / ( .3 + L * .06 ) ) + 1e-4; g += s.rgb * k; W += k; } g /= W; if ( ! bad( g ) ) col += g; }
      col *= 1. - r2 * .55;
      col = ACESFilmicToneMapping( col );
      float l = dot( col, vec3( .2126, .7152, .0722 ) );
      col = mix( vec3( l ), col, 1.1 );                                   // a touch more saturation
      col = mix( col, col * vec3( 1.045, 1., .94 ), smoothstep( .25, .9, l ) * uWarm ); // warm highlights
      col = mix( col, col + vec3( -.004, .004, .014 ), 1. - smoothstep( 0., .35, l ) ); // cool shadows
      gl_FragColor = sRGBTransferOETF( vec4( clamp( col, 0., 1. ), 1. ) );
      float n = fract( sin( dot( gl_FragCoord.xy + fract( uTime ) * 61., vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
      gl_FragColor.rgb += ( n - .5 ) * .014;
      gl_FragColor.rgb *= 1. - uFade;
    }`,
};

export class Graphics {
  constructor(canvas, quality) {
    this.q = { ...QUALITY[quality] }; this.quality = quality; if (this.q.soft) this.q.soft = softShadows(); G.uPom.value = this.q.pom ? 1 : 0;
    const r = (this.renderer = ctx.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false;
    this.scene = ctx.scene = new THREE.Scene();
    this.camera = ctx.camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 6000); this.camera.layers.enable(1); // layer 1: seen by the eye, left out of mirrors
    this.csm = ctx.csm = new CSM({ camera: this.camera, parent: this.scene, cascades: this.q.cascades, maxFar: this.q.far, mode: 'practical', shadowMapSize: this.q.map, lightDirection: new THREE.Vector3(-0.5, -0.6, 0.4).normalize(), lightIntensity: 3, lightNear: 1, lightFar: 1500, lightMargin: 420, shadowBias: -0.00012 });
    this.csm.fade = true;
    for (const l of this.csm.lights) l.shadow.normalBias = 0.06;
    this.skies = {}; this.scale = 1; this.fps = 60; this.fadeV = 1; this.fadeT = 0;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(r, rt);
    this.ao = new N8AOPass(this.scene, this.camera, innerWidth, innerHeight);
    Object.assign(this.ao.configuration, { aoRadius: 2.6, distanceFalloff: 1.2, intensity: this.q.ao ? 2.6 : 0, halfRes: true, depthAwareUpsampling: true, gammaCorrection: false, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10 });
    this.ao.configuration.color.set(0.02, 0.015, 0.03);
    this.ao.setQualityMode?.('Medium'); this.ao.configuration.halfRes = true;
    if (this.ao.beautyRenderTarget) this.ao.beautyRenderTarget.samples = this.q.msaa;
    this.composer.addPass(this.ao);
    this.vol = new Volumetrics(this, () => this.ao.beautyRenderTarget.depthTexture, G); this.vol.enabled = !!this.q.vol; this.composer.addPass(this.vol); this.mirror = this.q.mirror ? new Mirror(r, this.scene, G) : null; if (!this.mirror) G.uRefl.value = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.pv = new THREE.Matrix4(); this.vp = new THREE.Matrix4();
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.22, 0.65, 1.05);
    const hp = this.bloom.materialHighPassFilter; hp.fragmentShader = hp.fragmentShader.replace('void main() {', `${GLSL_OK}\nvoid main() {`).replace(/(vec4 texel = [^;]+;)/, '$1 texel = bad( texel.rgb ) ? vec4( 0. ) : min( texel, vec4( 8. ) );'); if (!hp.fragmentShader.includes('bad( texel')) console.error('bloom guard did not apply');
    this.bloom.enabled = this.q.bloom; this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader); this.composer.addPass(this.final); this.smaa = new SMAAPass(); this.smaa.enabled = this.quality !== 'low'; this.composer.addPass(this.smaa); // smooths what multisampling cannot: edges drawn inside shaders
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const px = Math.min(devicePixelRatio, this.q.px) * this.scale;
    this.renderer.setPixelRatio(px); this.renderer.setSize(innerWidth, innerHeight);
    this.composer.setPixelRatio(px); this.composer.setSize(innerWidth, innerHeight); this.mirror?.size(innerWidth * px, innerHeight * px);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.csm.updateFrustums();
  }
  async loadSky(k) {
    if (this.skies[k]) return this.skies[k];
    const t = await new HDRLoader().loadAsync(`assets/hdri/${TIMES[k].hdr}.hdr`);
    return (this.skies[k] = prepareSky(t, TIMES[k].az));
  }
  async setTime(k, instant) {
    const sky = await this.loadSky(k), t = TIMES[k];
    if (!instant) { this.fadeT = 1; await new Promise((r) => setTimeout(r, 450)); }
    this.time = k; const s = this.scene;
    s.background = sky.bg; s.environment = sky.env; s.environmentIntensity = t.env / sky.mean; const kb = t.bg / sky.mean; s.backgroundIntensity = kb; s.backgroundBlurriness = 0;
    G.uSunDir.value.copy(sky.dir); G.uSunCol.value.set(t.col); G.uFogCol.value.setRGB(...sky.horizon.map((v) => v * kb * 0.92)); G.uGlow.value = t.glow; G.uFogD.value = t.fogD;
    G.uNight.value = t.night; G.uWet.value = t.wet; G.uRain.value = t.rain;
    this.csm.lightDirection.copy(sky.dir).negate();
    for (const l of this.csm.lights) { l.color.set(t.col); l.intensity = t.sun; }
    this.final.uniforms.toneMappingExposure.value = t.exp; this.final.uniforms.uWarm.value = k === 'sunset' ? 1 : 0.4;
    this.bloom.strength = k === 'night' ? 0.34 : k === 'monsoon' ? 0.26 : 0.14;
    this.fadeT = 0;
  }
  // Keeps the frame rate steady by nudging the internal resolution instead of dropping effects.
  adapt(dt) {
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.04; this.adT = (this.adT || 0) + dt;
    if (this.adT < 2.5 || document.hidden || this.lockScale) return; this.adT = 0;
    const s = this.fps < 45 ? Math.max(0.6, this.scale - 0.1) : this.fps > 57 ? Math.min(1, this.scale + 0.05) : this.scale;
    if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this.resize(); }
  }
  render(dt, speed) {
    this.renderer.info.reset();
    G.uTime.value += dt; this.final.uniforms.uTime.value = G.uTime.value; const u = this.final.uniforms, c = this.camera;
    this.fadeV += (this.fadeT - this.fadeV) * Math.min(1, dt * 7); this.final.uniforms.uFade.value = this.fadeV;
    this.csm.update(); for (const l of this.csm.lights) { const k = l.shadow.camera; l.shadow.radius = this.q.soft ? (this.q.map / (k.right - k.left)) * TIMES[this.time].soft : 1; }
    // one mirror, used where it shows: the street when it is wet, otherwise the sea when it is near
    const t = TIMES[this.time], street = this.mirror && t.wet > 0.2, sea = this.mirror && !street && this.seaDist < 420; G.uReflP.value.set(street ? 1 : 0, sea ? 1 : street ? 0.6 : 0, street ? 0.07 : -2.4); if (street || sea) this.mirror.render(c, G.uReflP.value.z);
    // motion blur wants this frame and the last in the same units, whatever the frame rate
    this.vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); u.uInv.value.copy(this.vp).invert(); u.uPrev.value.copy(this.pv); u.uEye.value.setFromMatrixPosition(c.matrixWorld); const cut = this.cut || !this.seen; this.cut = false; this.seen = true; u.uBlur.value = this.q.blur && !cut ? Math.min(1.5, 0.0085 / Math.max(dt, 0.002)) : 0; this.pv.copy(this.vp); u.tVol.value = this.vol.enabled ? this.vol.rt.texture : BLACK; u.tDepth.value = this.ao.beautyRenderTarget.depthTexture; this.vol.m.uniforms.uVol.value.set(...t.vol);
    this.composer.render(dt);
  }
}
