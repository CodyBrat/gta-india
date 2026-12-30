// Screen and scene effects that need more than one material: planar reflections, volumetric light, soft shadows.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// SOFT SHADOWS. Real shadows are crisp at the contact point and spread with distance. Two rings of depth-shifted taps estimate
// how far away the blocker is, then the filter widens to match. A receiver-plane slope keeps wide filters free of acne.
export function softShadows() {
  const C = THREE.ShaderChunk, k = 'shadowmap_pars_fragment', a = C[k].indexOf('// Hardware PCF with LinearFilter'), b = C[k].indexOf(') * 0.2;', a); if (a < 0 || b < 0) return false;
  C[k] = C[k].slice(0, a) + `
    vec2 texelSize = 1. / shadowMapSize; float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
    vec3 dx_ = dFdx( shadowCoord.xyz ), dy_ = dFdy( shadowCoord.xyz ); float det_ = dx_.x * dy_.y - dx_.y * dy_.x;
    vec2 gz_ = abs( det_ ) > 1e-14 ? vec2( dy_.y * dx_.z - dx_.y * dy_.z, dx_.x * dy_.z - dy_.x * dx_.z ) / det_ : vec2( 0. ); float gl_ = length( gz_ ), gm_ = .0012 / ( 14. * texelSize.x ); if ( gl_ > gm_ ) gz_ *= gm_ / gl_;
    float far_ = 0.; vec2 s_ = clamp( shadowRadius * 7., 2., 11. ) * texelSize;
    for ( int i = 0; i < 6; i ++ ) { vec2 o_ = vogelDiskSample( i, 6, phi ) * s_; float m_ = i < 2 ? 1.2 : i < 4 ? 5. : 18.; far_ += ( 1. - texture( shadowMap, vec3( shadowCoord.xy + o_, shadowCoord.z + dot( o_, gz_ ) - m_ / 1499. ) ) ) * ( i < 2 ? 1. : i < 4 ? 3. : 8. ); }
    vec2 radius = clamp( shadowRadius * ( .5 + far_ ), 1., 13. ) * texelSize; shadow = 0.;
    for ( int i = 0; i < 9; i ++ ) { vec2 o_ = vogelDiskSample( i, 9, phi ) * radius; shadow += texture( shadowMap, vec3( shadowCoord.xy + o_, shadowCoord.z + dot( o_, gz_ ) ) ); }
    shadow /= 9.;` + C[k].slice(b + 8); return true;
}

// PLANAR REFLECTION. The city is drawn a second time from under the street (or under the sea), then wet ground looks it up.
export class Mirror {
  constructor(renderer, scene, U) { this.r = renderer; this.s = scene; this.U = U; this.cam = new THREE.PerspectiveCamera(); this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 0 }); U.uRefl.value = this.rt.texture; this.pl = new THREE.Plane(); this.n = new THREE.Vector4(); this.q = new THREE.Vector4(); this.v = new THREE.Vector3(); }
  size(w, h) { this.rt.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); }
  render(cam, y) {
    const c = this.cam, e = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), d = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld); if (e.y < y + 0.05) return;
    c.position.set(e.x, 2 * y - e.y, e.z); c.up.set(up.x, -up.y, up.z); c.lookAt(e.x + d.x, 2 * y - e.y - d.y, e.z + d.z); c.near = cam.near; c.far = cam.far; c.updateMatrixWorld(); c.projectionMatrix.copy(cam.projectionMatrix); c.up.set(0, 1, 0);
    this.U.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // slide the near plane onto the mirror so nothing below it leaks in
    this.pl.setFromNormalAndCoplanarPoint(this.v.set(0, 1, 0), new THREE.Vector3(0, y - 0.02, 0)).applyMatrix4(c.matrixWorldInverse); const n = this.n.set(this.pl.normal.x, this.pl.normal.y, this.pl.normal.z, this.pl.constant), P = c.projectionMatrix.elements, q = this.q; q.set((Math.sign(n.x) + P[8]) / P[0], (Math.sign(n.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); n.multiplyScalar(2 / n.dot(q)); P[2] = n.x; P[6] = n.y; P[10] = n.z + 1; P[14] = n.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const r = this.r, sh = r.shadowMap.autoUpdate, t = r.getRenderTarget(); r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; r.setRenderTarget(this.rt); r.clear(); r.render(this.s, c); r.setRenderTarget(t); r.shadowMap.autoUpdate = sh;
  }
}

// VOLUMETRIC LIGHT. A half-size march from the eye to the first surface. Each step asks the sun's real shadow maps whether it is
// lit, and reads the baked lamp map, so shafts fall between buildings and street lamps glow in the haze.
export class Volumetrics extends Pass {
  constructor(gfx, depth, U) {
    super(); this.needsSwap = false; this.g = gfx; this.depth = depth; this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() }, uSm: { value: [0, 1, 2].map(() => new THREE.Matrix4()) }, uS0: { value: null }, uS1: { value: null }, uS2: { value: null }, uBr: { value: new THREE.Vector3() }, uVol: { value: new THREE.Vector3() }, uTime: U.uTime, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uLampCol: U.uLampCol, uWorld: U.uWorld, uWorldRect: U.uWorldRect, uHead: U.uHead, uHeadDir: U.uHeadDir },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 1., 1. ); }',
      fragmentShader: `precision highp sampler2DShadow; varying vec2 vUv; uniform sampler2D tDepth, uWorld; uniform sampler2DShadow uS0, uS1, uS2; uniform mat4 uInv, uSm[3]; uniform vec3 uEye, uFwd, uBr, uVol, uSunDir, uSunCol, uLampCol; uniform vec4 uWorldRect, uHead, uHeadDir; uniform float uTime;
        float lit( vec3 p, float z ){ if ( z > uBr.z ) return 1.; vec3 c = ( ( z < uBr.x ? uSm[0] : z < uBr.y ? uSm[1] : uSm[2] ) * vec4( p, 1. ) ).xyz; if ( any( lessThan( c, vec3( 0. ) ) ) || any( greaterThan( c, vec3( 1. ) ) ) ) return 1.; c.z -= .0004; return z < uBr.x ? texture( uS0, c ) : z < uBr.y ? texture( uS1, c ) : texture( uS2, c ); }
        void main(){
          float d = texture2D( tDepth, vUv ).r; vec4 w = uInv * vec4( vec3( vUv, d ) * 2. - 1., 1. ); vec3 r = w.xyz / w.w - uEye; float L = length( r ); r /= L; L = min( L, 170. ); float fz = dot( r, uFwd );
          const int N = 18; float j = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + mod( floor( uTime * 60. ), 16. ) * 5.588, vec2( .06711056, .00583715 ) ) ) ), sun = 0., lamp = 0., head = 0., prev = 0.;
          for ( int i = 0; i < N; i ++ ) { float k = ( float( i ) + j ) / float( N ), t = L * k * k, dt = t - prev; prev = t; vec3 p = uEye + r * t; float h = exp( -max( p.y, 0. ) / 26. ), a = exp( -t * .006 );
            if ( uVol.x > .001 ) sun += lit( p, t * fz ) * h * a * dt;
            if ( uVol.y > .001 ) lamp += texture2D( uWorld, ( p.xz - uWorldRect.xy ) / uWorldRect.zw ).r * smoothstep( 8.2, 5.8, p.y ) * smoothstep( -.4, 3., p.y ) * a * dt;
            if ( uHead.w > .01 ) { vec3 q = p - vec3( uHead.x, .7, uHead.y ); float D = length( q ); head += smoothstep( .9, .99, dot( q / D, normalize( vec3( uHeadDir.x, -.03, uHeadDir.z ) ) ) ) * exp( -D * .09 ) * dt; } }
          float c = dot( r, uSunDir ), g = .74, ph = ( 1. - g * g ) / pow( 1. + g * g - 2. * g * c, 1.5 ) * .0796;
          gl_FragColor = vec4( uSunCol * sun * uVol.x * ( ph + .008 ) + uLampCol * lamp * uVol.y + vec3( 1., .93, .78 ) * head * uHead.w * uVol.z, L ); }` });
    this.quad = new FullScreenQuad(this.m);
  }
  setSize(w, h) { this.rt.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); }
  render(r) {
    const u = this.m.uniforms, { csm, camera: c } = this.g, L = csm.lights, F = Math.min(c.far, csm.maxFar); if (L.some((l) => !l.shadow.map?.depthTexture)) return; u.tDepth.value = this.depth(); u.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse); u.uEye.value.setFromMatrixPosition(c.matrixWorld); c.getWorldDirection(u.uFwd.value);
    for (let i = 0; i < 3; i++) { const l = L[Math.min(i, L.length - 1)]; u.uSm.value[i].copy(l.shadow.matrix); u['uS' + i].value = l.shadow.map.depthTexture; } const b = csm.breaks; u.uBr.value.set(b[0] * F, b[Math.min(1, b.length - 1)] * F, b[Math.min(2, b.length - 1)] * F);
    r.setRenderTarget(this.rt); this.quad.render(r);
  }
}
