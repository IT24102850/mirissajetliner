import { THREE, GLSL_CAUSTIC, GLSL_NOISE, mergeGeometries, rng, lerp } from './lib.js';

/**
 * Everything below y = 0: the underside of the surface (Snell's window),
 * a gradient water volume, god rays, marine snow, bubble columns, the seabed
 * and the reef shelf the finale sits on. Plus a caustics patch any lit
 * material can opt into.
 */
export const causticU = { uCausticTime: { value: 0 }, uCausticStrength: { value: 1 } };

export function addCaustics(material) {
  if (!material || material.userData.caustic) return;
  material.userData.caustic = true;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    Object.assign(shader.uniforms, causticU);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vCWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vCWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCWorld;\nuniform float uCausticTime, uCausticStrength;\n${GLSL_CAUSTIC}`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float facing = max(dot(normal, upV), 0.0);
          float depthK = exp(min(vCWorld.y, 0.0) * 0.03) * step(vCWorld.y, 0.0);
          float c = causticAt(vCWorld.xz * 0.11, uCausticTime) + 0.6 * causticAt(vCWorld.xz * 0.27 + 0.3, uCausticTime * 1.3);
          outgoingLight += vec3(0.55, 0.9, 1.0) * c * facing * depthK * uCausticStrength * 0.42;
        }
        #include <opaque_fragment>`);
  };
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.customProgramCacheKey = () => key() + '|caustic';
  material.needsUpdate = true;
}

/**
 * Options (home defaults): sun vector, rayTint, seabed (false = open water),
 * bubbles (column [x, z] list; [] = none), particles scale.
 */
const HOME_COLUMNS = [
  [-4.5, -2], [3.8, -6], [-7, -12], [6, -16], [-12, -26], [12, -34], [-9, -48], [14, -58], [-14, -70],
  [10, -84], [-16, -98], [16, -110], [-18, -124], [18, -136], [-10, -150], [12, -160], [-22, -168], [22, -176], [-6, -182], [6, -150],
];
export function createBelow({ quality, sun: SUN, rayTint = '#bfeeff', seabed: withSeabed = true, bubbles: cols = HOME_COLUMNS, R = rng(3) }) {
  const group = new THREE.Group();
  const fogColor = new THREE.Color('#1a6a8a');

  // ---------- Water volume: gradient dome that follows the camera ----------
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uFog: { value: fogColor }, uLift: { value: 1 } },
      vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`uniform vec3 uFog; uniform float uLift; varying vec3 vDir;
        void main(){ float y = normalize(vDir).y;
          vec3 up = uFog * (1.9 * uLift) + vec3(0.05, 0.16, 0.2) * uLift;
          vec3 c = y > 0.0 ? mix(uFog, up, pow(y, 0.8)) : mix(uFog, uFog * 0.32, pow(-y, 0.7));
          gl_FragColor = vec4(c, 1.0); }`,
    }),
  );
  dome.renderOrder = -2;
  dome.frustumCulled = false;
  group.add(dome);

  // ---------- Underside of the surface: Snell's window + total internal reflection ----------
  const surfaceU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uSun: { value: SUN.clone() }, uDeep: { value: new THREE.Color('#0d3f57') }, uGlow: { value: 1 },
  }]);
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 700, 1, 1).rotateX(Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: surfaceU, fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        varying vec3 vW;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <fog_pars_fragment>
        ${GLSL_CAUSTIC}
        ${GLSL_NOISE}
        uniform float uTime, uGlow; uniform vec3 uSun, uDeep; varying vec3 vW;
        void main(){
          vec3 V = normalize(vW - cameraPosition);
          vec2 p = vW.xz; float t = uTime;
          vec2 g = vec2(cos(p.x * 0.31 + t * 0.8) + cos(p.x * 0.17 - p.y * 0.21 + t * 0.6), cos(p.y * 0.27 - t * 0.7) + cos(p.y * 0.13 + p.x * 0.19 - t * 0.5)) * 0.07;
          g += (vec2(vnoise(p * 0.35 + t * 0.3), vnoise(p * 0.35 - t * 0.28 + 7.0)) - 0.5) * 0.07;
          vec3 N = normalize(vec3(g.x, -1.0, g.y));
          float cosi = -dot(V, N);
          float eta = 1.333;
          float k = 1.0 - eta * eta * (1.0 - cosi * cosi);
          float win = smoothstep(-0.15, 0.35, k);
          vec3 Rr = k > 0.0 ? normalize(eta * V + (eta * cosi - sqrt(max(k, 0.0))) * N) : vec3(0.0, 1.0, 0.0);
          float sunA = max(dot(Rr, normalize(uSun + vec3(0.0, 0.35, 0.0))), 0.0);
          vec3 sky = mix(vec3(1.05, 0.95, 0.82), vec3(0.75, 0.93, 1.05), clamp(Rr.y, 0.0, 1.0));
          sky += vec3(2.4, 1.7, 1.0) * pow(sunA, 30.0) + vec3(0.6, 0.45, 0.3) * pow(sunA, 4.0);
          float shimmer = causticAt(p * 0.06, t * 0.7) * 0.6 + 0.4 * causticAt(p * 0.15 + 2.0, t);
          vec3 tir = uDeep * (0.75 + 0.5 * shimmer) + vec3(0.04, 0.09, 0.11) * vnoise(p * 2.0 + t);
          vec3 col = mix(tir, sky * (0.85 + 0.4 * shimmer), win) * uGlow;
          // bright rim right at the edge of the window
          col += vec3(0.9, 1.0, 1.0) * smoothstep(0.08, 0.0, abs(k - 0.02)) * 0.25 * uGlow;
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    }),
  );
  surface.frustumCulled = false;
  surface.position.y = -0.02;
  group.add(surface);

  // ---------- God rays ----------
  const rays = new THREE.Group();
  const rayMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uI: { value: 1 }, uTint: { value: new THREE.Color(rayTint) } },
    vertexShader: /* glsl */`varying vec2 vUv; varying float vD; varying float vSeed; attribute float aSeed;
      void main(){ vUv = uv; vSeed = aSeed; vec4 mv = modelViewMatrix * vec4(position,1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`${GLSL_NOISE}
      uniform float uTime, uI; uniform vec3 uTint; varying vec2 vUv; varying float vD; varying float vSeed;
      void main(){
        float x = vUv.x;
        float stripes = fbm(vec2(x * 4.0 + vSeed * 13.0 + uTime * 0.05, uTime * 0.07 + vSeed)) ;
        float edge = smoothstep(0.0, 0.5, x) * smoothstep(1.0, 0.5, x);
        float vert = pow(vUv.y, 1.6);                  // bright at the surface (uv.y = 1)
        float near = smoothstep(2.0, 12.0, vD) * exp(-vD * 0.012);
        float a = edge * vert * near * smoothstep(0.3, 0.8, stripes) * uI * 0.5;
        gl_FragColor = vec4(uTint * a, a);
      }`,
  });
  const rayCount = quality.small ? 12 : 22;
  const rayGeo = new THREE.PlaneGeometry(1, 1, 1, 1).translate(0, -0.5, 0);
  const lean = new THREE.Vector3(SUN.x, 0, SUN.z).normalize().multiplyScalar(-0.22); // rays lean away from the sun
  for (let i = 0; i < rayCount; i++) {
    const g = new THREE.BufferGeometry().copy(rayGeo);
    const s = R();
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute([s, s, s, s], 1));
    const m = new THREE.Mesh(g, rayMat);
    const w = 3 + R() * 7, h = 34 + R() * 26;
    m.scale.set(w, h, 1);
    const holder = new THREE.Group();
    holder.position.set((R() - 0.5) * 64, 0, 10 - (i / rayCount) * 200 + (R() - 0.5) * 8);
    holder.rotation.set(lean.z * 1.0, 0, -lean.x * 1.0 - 0.12);
    holder.add(m);
    holder.userData = { m, ph: R() * 6.28 };
    rays.add(holder);
  }
  group.add(rays);

  // ---------- Marine snow (wraps around the camera) ----------
  const snowN = quality.small ? 1100 : 3000;
  const snowGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(snowN * 3), ss = new Float32Array(snowN);
  for (let i = 0; i < snowN; i++) { sp[i * 3] = R() * 60; sp[i * 3 + 1] = R() * 40; sp[i * 3 + 2] = R() * 60; ss[i] = R(); }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(ss, 1));
  const snowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 600 }, uI: { value: 1 } },
    vertexShader: /* glsl */`attribute float aSeed; uniform float uTime, uScale; uniform vec3 uCam; varying float vA;
      void main(){
        vec3 size = vec3(60.0, 40.0, 60.0);
        vec3 p = position + vec3(uTime * 0.22 + sin(uTime * 0.3 + aSeed * 30.0) * 0.4, -uTime * 0.06 + sin(uTime * 0.2 + aSeed * 12.0) * 0.3, uTime * 0.08);
        p = mod(p - uCam + size * 0.5, size) - size * 0.5 + uCam;
        p.y = min(p.y, -0.3);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        vA = smoothstep(0.6, 3.0, d) * (1.0 - smoothstep(16.0, 30.0, d)) * (0.35 + 0.65 * aSeed);
        gl_PointSize = (0.03 + 0.05 * aSeed) * uScale / d;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`uniform float uI; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, r) * vA * uI; if (a < 0.005) discard; gl_FragColor = vec4(vec3(0.75, 0.9, 0.95) * a, a); }`,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  group.add(snow);

  // ---------- Bubble columns ----------
  const bubN = cols.length ? (quality.small ? 500 : 1500) : 0;
  const bp = new Float32Array(bubN * 3), bm = new Float32Array(bubN * 4);
  for (let i = 0; i < bubN; i++) {
    const c = cols[i % cols.length];
    const floor = c[1] < -40 ? -42 : -30;
    bp[i * 3] = c[0] + (R() - 0.5) * 0.9; bp[i * 3 + 1] = floor; bp[i * 3 + 2] = c[1] + (R() - 0.5) * 0.9;
    bm[i * 4] = R(); bm[i * 4 + 1] = 0.7 + R() * 1.1; bm[i * 4 + 2] = -floor; bm[i * 4 + 3] = 0.012 + R() * R() * R() * 0.07;
  }
  const bubGeo = new THREE.BufferGeometry();
  bubGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bubGeo.setAttribute('aM', new THREE.BufferAttribute(bm, 4));
  const bubMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uScale: { value: 600 } },
    vertexShader: /* glsl */`attribute vec4 aM; uniform float uTime, uScale; varying float vA;
      void main(){
        float h = mod(aM.x * aM.z + uTime * aM.y, aM.z);
        vec3 p = position + vec3(sin(uTime * 3.0 + aM.x * 40.0) * 0.12 * (0.4 + h * 0.05), h, cos(uTime * 2.6 + aM.x * 27.0) * 0.12);
        float sz = aM.w * (1.0 + h * 0.025);   // bubbles grow as pressure drops
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = smoothstep(0.0, 1.0, h) * (1.0 - smoothstep(aM.z - 0.6, aM.z, h)) * (1.0 - smoothstep(30.0, 60.0, -mv.z));
        gl_PointSize = sz * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
        if (r > 0.5) discard;
        float rim = smoothstep(0.32, 0.47, r) * smoothstep(0.5, 0.46, r);
        float hi = smoothstep(0.16, 0.0, length(d - vec2(-0.14, -0.16)));
        float a = (rim * 0.85 + hi + 0.06) * vA;
        gl_FragColor = vec4(vec3(0.85, 0.97, 1.0) * (0.9 + hi), a * 0.85); }`,
  });
  const bubbles = new THREE.Points(bubGeo, bubMat);
  bubbles.frustumCulled = false;
  group.add(bubbles);

  // ---------- Seabed + reef shelf ----------
  const seabed = withSeabed ? makeSeabed(quality, R) : null;
  if (seabed) group.add(seabed.group);

  // ---------- Lights for this half ----------
  const sun = new THREE.DirectionalLight('#d8f4ff', 1.6);
  sun.position.set(SUN.x * 30, 100, SUN.z * 30);
  const hemi = new THREE.HemisphereLight('#7fd4f0', '#06141f', 1.25);
  const rim = new THREE.DirectionalLight('#57c7e6', 0.9);
  rim.position.set(0, 40, -140);

  const camXZ = new THREE.Vector3();
  function update(time, dt, camera, look) {
    surfaceU.uTime.value = time;
    rayMat.uniforms.uTime.value = time;
    snowMat.uniforms.uTime.value = time;
    snowMat.uniforms.uCam.value.copy(camera.position);
    bubMat.uniforms.uTime.value = time;
    causticU.uCausticTime.value = time * 0.45;
    dome.position.copy(camera.position);
    surface.position.x = camera.position.x; surface.position.z = camera.position.z;
    // rays turn about their own long axis to face the camera
    for (const h of rays.children) {
      const m = h.userData.m;
      camXZ.copy(camera.position); h.worldToLocal(camXZ);
      m.rotation.y = Math.atan2(camXZ.x, camXZ.z) + Math.sin(time * 0.15 + h.userData.ph) * 0.12;
    }
  }

  function setLook({ fog, density, rays: ri, snow: si, glow, lift }) {
    fogColor.copy(fog);
    rayMat.uniforms.uI.value = ri;
    snowMat.uniforms.uI.value = si;
    surfaceU.uGlow.value = glow;
    dome.material.uniforms.uLift.value = lift;
  }

  function setScale(pxPerUnitAtOneMetre) {
    snowMat.uniforms.uScale.value = pxPerUnitAtOneMetre;
    bubMat.uniforms.uScale.value = pxPerUnitAtOneMetre;
  }

  function halfParticles() { snowGeo.setDrawRange(0, snowN >> 1); bubGeo.setDrawRange(0, bubN >> 1); }

  return { group, surface, dome, fogColor, sun, hemi, rim, update, setLook, setScale, seabed, rayMat, halfParticles };
}

// ---------------------------------------------------------------------------
export function seabedHeight(x, z) {
  // deep floor ~ −44; the reef floor rises to ~ −42 from z −135 on
  const reef = 2.4 * THREE.MathUtils.smoothstep(-z, 128, 145);
  const dunes = Math.sin(x * 0.11 + z * 0.05) * 0.6 + Math.sin(x * 0.043 - z * 0.12) * 0.9 + Math.sin(x * 0.27 + z * 0.31) * 0.25;
  return -44.5 + reef + dunes;
}

function makeSeabed(quality, R) {
  const group = new THREE.Group();
  const seg = quality.small ? 90 : 160;
  const geo = new THREE.PlaneGeometry(420, 360, seg, seg).rotateX(-Math.PI / 2);
  geo.translate(0, 0, -110);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c1 = new THREE.Color('#3b4a45'), c2 = new THREE.Color('#6a6a55'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, seabedHeight(x, z));
    c.copy(c1).lerp(c2, 0.5 + 0.5 * Math.sin(x * 0.07 + z * 0.09));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const sandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  addCaustics(sandMat);
  group.add(new THREE.Mesh(geo, sandMat));

  // Rocks: noise-displaced icospheres, three prototypes
  const rockMat = new THREE.MeshStandardMaterial({ color: '#2f403f', roughness: 0.9, flatShading: true });
  addCaustics(rockMat);
  const dummy = new THREE.Object3D();
  const rockN = quality.small ? 26 : 60;
  for (let k = 0; k < 3; k++) {
    const g = new THREE.IcosahedronGeometry(1, 2);
    const p = g.attributes.position;
    const a = R() * 10;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const n = 1 + 0.28 * Math.sin(v.x * 3.1 + a) * Math.cos(v.y * 2.7 + a) + 0.16 * Math.sin(v.z * 5.3 + a * 2);
      v.multiplyScalar(n); v.y *= 0.62;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const inst = new THREE.InstancedMesh(g, rockMat, Math.ceil(rockN / 3));
    for (let i = 0; i < inst.count; i++) {
      const x = (R() - 0.5) * 130, z = -85 - R() * 110;
      const s = 1.2 + R() * R() * 5;
      dummy.position.set(x, seabedHeight(x, z) + s * 0.2, z);
      dummy.rotation.set(R() * 0.4, R() * 6.28, R() * 0.4);
      dummy.scale.set(s * (0.8 + R() * 0.6), s, s * (0.8 + R() * 0.6));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    group.add(inst);
  }

  // Branching corals: merged tapered cylinders, two prototypes
  const coralMat = new THREE.MeshStandardMaterial({ roughness: 0.7, emissive: '#0b2a33', emissiveIntensity: 0.35 });
  addCaustics(coralMat);
  const coralN = quality.small ? 40 : 110;
  const palette = ['#b8705a', '#c98a6a', '#8f5f7a', '#d4a06a', '#6f8f7a', '#a85f5f', '#e0b48a', '#7a6aa0'];
  for (let k = 0; k < 2; k++) {
    const parts = [];
    const branch = (o, dir, len, r, depth) => {
      const g = new THREE.CylinderGeometry(r * 0.6, r, len, 6, 1);
      g.translate(0, len / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      g.applyQuaternion(q); g.translate(o.x, o.y, o.z);
      g.deleteAttribute('uv');
      parts.push(g.toNonIndexed());
      if (depth <= 0) return;
      const end = o.clone().add(dir.clone().multiplyScalar(len));
      const nB = k === 0 ? 3 : 2;
      for (let b = 0; b < nB; b++) {
        const nd = dir.clone().add(new THREE.Vector3((R() - 0.5) * 1.8, 0.15 + R() * 0.3, (R() - 0.5) * 1.8)).normalize();
        branch(end, nd, len * (0.55 + R() * 0.2), r * 0.72, depth - 1);
      }
    };
    branch(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 0.55, 0.2, k === 0 ? 3 : 4);
    const g = mergeGeometries(parts);
    g.computeVertexNormals();
    const inst = new THREE.InstancedMesh(g, coralMat, Math.ceil(coralN / 2));
    for (let i = 0; i < inst.count; i++) {
      const x = (R() - 0.5) * 110, z = -138 - R() * 52;
      const s = 0.9 + R() * 1.6;
      dummy.position.set(x, seabedHeight(x, z) - 0.15, z);
      dummy.rotation.set((R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, new THREE.Color(palette[Math.floor(R() * palette.length)]));
    }
    group.add(inst);
  }
  return { group };
}

export { lerp };
