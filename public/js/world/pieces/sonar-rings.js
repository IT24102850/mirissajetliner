import { THREE } from '../lib.js';
import { windowFade } from './overlay.js';

/**
 * SonarRings — echolocation made visible: thin rings that leave an animal's head,
 * widen and fade, one after another (sperm whale clicks, dolphin sonar). Real 3D,
 * so they sit in the water at the right depth, get the depth of field and pass
 * behind other animals.
 *
 *   createSonarRings(parent, {
 *     anchor(out),            // world point the pulses leave from (e.g. the forehead)
 *     dir(out)?,              // optional travel direction: rings drift forward along it
 *     count: 4, period: 2.4,  // rings alive at once, seconds per ring
 *     radius: 5, travel: 3,   // final radius and forward drift (world units)
 *     color: '#7dd3fc',
 *     show: [p0, p1],
 *   }) → { group, update(camera, p, dt, time) }
 *
 * Each ring is a camera-facing quad drawn by a fragment shader (one soft annulus), so
 * it stays a clean line at any size. Additive and depth-write off, like the bubbles.
 */
const VERT = `varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
  uniform vec3 uColor; uniform float uAlpha; uniform float uWidth;
  varying vec2 vUv;
  void main(){
    float r = length(vUv);
    float d = abs(r - 0.94);
    float a = smoothstep(uWidth, 0.0, d) + 0.35 * smoothstep(uWidth * 4.0, 0.0, d);
    gl_FragColor = vec4(uColor * a * uAlpha, a * uAlpha);
  }`;

export function createSonarRings(parent, opt) {
  const { anchor, dir, count = 4, period = 2.4, radius = 5, travel = 3, color = '#7dd3fc', show = [0, 1] } = opt;
  const group = new THREE.Group();
  group.name = 'sonar';
  const geo = new THREE.PlaneGeometry(2, 2);
  const rings = Array.from({ length: count }, () => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 0 }, uWidth: { value: 0.02 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 3;
    group.add(m);
    return m;
  });
  parent.add(group);

  const O = new THREE.Vector3(), D = new THREE.Vector3();
  let fade = 0;

  function update(camera, p, dt, time) {
    fade = windowFade(p, show);
    group.visible = fade > 0.01;
    if (!group.visible) return;
    anchor(O);
    if (dir) dir(D).normalize(); else D.set(0, 0, 0);
    rings.forEach((m, i) => {
      const k = ((time / period) + i / count) % 1;           // 0 → 1 over a ring's life
      const s = 0.4 + k * radius;
      m.position.copy(O).addScaledVector(D, k * travel);
      m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(s);
      const life = Math.sin(Math.PI * Math.min(1, k * 1.25)) * (1 - k);   // quick swell, long fade
      m.material.uniforms.uAlpha.value = fade * life * 1.2;
      m.material.uniforms.uWidth.value = 0.012 + 0.03 / (1 + s);           // thin when wide
    });
  }

  return { group, update };
}
