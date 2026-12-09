import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/**
 * Mirissa Jetliner — Interactive 3D Scrollable Cinematic Ocean Engine
 * Combines rigged CC0 animated 3D marine animal GLB models (whales, dolphins,
 * manta rays, sharks, and reef fish) with scroll-scrubbed depth choreography,
 * interactive click/hover species spotlights, 3D bubble & sonar bursts,
 * follow-camera modes, "Watch as Film" playback, and optional Web Audio ocean sound.
 */
(function initOceanCinema() {
  const canvas = document.getElementById('oceanCanvas');
  if (!canvas) return;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* This scene sits behind every page on the site, so it has to be a good
     guest on a mid-range phone on mobile data. `lowPower` trims the parts
     that cost the most per pixel — antialiasing, resolution, particle count
     and the god-ray planes, which are large overlapping transparent quads and
     the single most expensive thing here on a tile-based mobile GPU. */
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const lowPower =
    coarse ||
    window.innerWidth < 760 ||
    (navigator.hardwareConcurrency || 4) <= 4 ||
    (navigator.deviceMemory || 4) <= 4;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !lowPower,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    document.documentElement.classList.add('no-webgl');
    return;
  }

  // Capping at 1.5 rather than 2 roughly halves the shaded pixels on a 3x
  // phone screen; at this scale, through fog, the difference is invisible.
  const maxPixelRatio = lowPower ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const fogColor = new THREE.Color('#072938');
  const fog = new THREE.FogExp2(fogColor.getHex(), 0.019);
  scene.fog = fog;
  scene.background = fogColor.clone();

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 240);
  camera.position.set(-2.5, 1.4, 15.5);

  // =========================================================================
  // 1. UNDERWATER 3-POINT LIGHTING FOR GLB MODELS & VESSEL
  // =========================================================================
  /* Underwater light is top-down and scarce. The previous rig lit the animals
     from every side at once, at roughly twice this strength, which bleached
     them into pale cut-outs — a whale close to camera came out warm tan
     instead of the near-black silhouette you actually see from a boat. Real
     depth reads as: bright rim along the back, body falling away to almost
     nothing, fog doing the rest. */
  const sunLight = new THREE.DirectionalLight('#ffd9a0', 1.35);
  sunLight.position.set(8, 30, 6);              // near-vertical, like the sun
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight('#f3a35c', 0.5);
  rimLight.position.set(-14, 10, -18);
  scene.add(rimLight);

  const hemiLight = new THREE.HemisphereLight('#52d8eb', '#04131b', 0.85);
  scene.add(hemiLight);

  // Kept dim on purpose: a bright lamp riding the camera is what flattened
  // anything that swam close, and nothing down here carries its own light.
  const camFillLight = new THREE.PointLight('#5de3f5', 0.38, 34, 1.6);
  scene.add(camFillLight);

  // =========================================================================
  // 2. SPECIES CATALOG (For Interactive Click Spotlights)
  // =========================================================================
  const SPECIES_INFO = {
    whale: {
      eyebrow: 'Balaenoptera musculus · Mirissa Giant',
      name: 'Blue Whale',
      sci: 'Largest creature ever known to exist',
      size: '24 – 30 m',
      season: 'Nov – Apr',
      depth: '0 – 120 m',
      desc: 'Frequent deep feeding lanes just miles off Mirissa Harbour. Watch for their towering 9-metre blow and massive arched back before a deep fluke dive.',
      focusKey: 'whale',
    },
    dolphin: {
      eyebrow: 'Stenella longirostris · Pod Acrobats',
      name: 'Spinner Dolphin',
      sci: 'Agile pods of 30 to 200+ dolphins',
      size: '1.8 – 2.2 m',
      season: 'Year-round',
      depth: '0 – 35 m',
      desc: 'Famous for riding the bow wake of Mirissa Jetliner and leaping skyward in rapid spinning arcs during calm morning crossings.',
      focusKey: 'dolphin',
    },
    manta: {
      eyebrow: 'Mobula birostris · Pelagic Glider',
      name: 'Oceanic Manta Ray',
      sci: 'Winged filter feeder of the southern shelf',
      size: '4.5 – 7.0 m',
      season: 'Dec – Apr',
      depth: '5 – 60 m',
      desc: 'Glides effortlessly through plankton-rich currents with sweeping wingbeats, occasionally somersaulting right beneath the surface sunbeams.',
      focusKey: 'manta',
    },
    shark: {
      eyebrow: 'Pelagic Cruiser · Deep Trench',
      name: 'Oceanic Reef Shark',
      sci: 'Graceful apex navigator of the drop-off',
      size: '2.5 – 4.0 m',
      season: 'Year-round',
      depth: '15 – 90 m',
      desc: 'Patrols the continental shelf edge off southern Sri Lanka, keeping the deep pelagic ecosystem healthy and balanced.',
      focusKey: 'shark',
    },
    humpback: {
      eyebrow: 'Megaptera novaeangliae · The Breacher',
      name: 'Humpback Whale',
      sci: 'Arabian Sea population, non-migratory',
      size: '12 – 16 m',
      season: 'Nov – Apr',
      depth: '0 – 200 m',
      desc: 'Hurls thirty tonnes clear of the water, often two or three times in a row, then crashes back in a wall of white water. Long white pectoral fins give it away from the boat.',
      focusKey: 'humpback',
    },
    sperm: {
      eyebrow: 'Physeter macrocephalus · Deep Diver',
      name: 'Sperm Whale',
      sci: 'Hunts squid a kilometre down, off the shelf edge',
      size: '11 – 16 m',
      season: 'Dec – Apr',
      depth: '0 – 1,200 m',
      desc: 'Family groups surface to rest, logging motionless with a bushy blow angled forward and to the left, before lifting their flukes high and vanishing for most of an hour.',
      focusKey: 'sperm',
    },
    orca: {
      eyebrow: 'Orcinus orca · Rare Transient',
      name: 'Orca',
      sci: 'Ocean-going pods that pass through',
      size: '6 – 8 m',
      season: 'Occasional',
      depth: '0 – 300 m',
      desc: "Not residents. A pod sweeps through every so often, fast, with the bull's two-metre dorsal fin slicing the surface. Blink and it has gone.",
      focusKey: 'orca',
    },
    fish: {
      eyebrow: 'Reef School · Coral Shallows',
      name: 'Tropical Reef Fish',
      sci: 'Clownfish & Mandarin reef schools',
      size: '8 – 15 cm',
      season: 'Year-round',
      depth: '1 – 25 m',
      desc: 'Vibrant reef swimmers darting through sunlit coastal waters around Weligama and Mirissa coral gardens. Click anywhere in the water to scatter or attract them!',
      focusKey: null,
    },
  };

  // =========================================================================
  // 3. GLTF / GLB MODEL LOADER & ORIENTATION CALIBRATOR
  // =========================================================================
  const loader = new GLTFLoader();
  const mixers = [];
  const hitProxies = [];
  const creatureRegistry = new Map(); // speciesKey -> array of animated creature controllers

  function registerCreature(key, controller) {
    if (!creatureRegistry.has(key)) creatureRegistry.set(key, []);
    creatureRegistry.get(key).push(controller);
  }

  /* Wet skin. Real marine animals are countershaded — dark backs so they
     vanish against the deep from above, pale bellies so they vanish against
     the bright surface from below — and their skin is glossy, not emissive.
     The old version added an emissive teal glow, which flattened every animal
     into a cartoon decal; lighting and fog do that job properly instead.
     Materials are cloned per instance so one pod member can't tint another. */
  function prepareModelMaterials(root, tint = null) {
    // Sketchfab exports of the nolanfa whales include a 4-vertex "water
    // surface" quad (material transp.*) 26-58 units across. Left in, it hangs
    // a flat blue-grey sheet over every whale.
    const helpers = [];
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (m && /^transp/i.test(m.name || '')) helpers.push(obj);
    });
    helpers.forEach((h) => h.parent && h.parent.remove(h));

    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;
      // Skinned bounding spheres are computed from the bind pose and go stale
      // once the animation deforms them, so three.js culls animals that are
      // plainly on screen. Cheaper to always draw them: the cast is tiny.
      obj.frustumCulled = false;
      obj.castShadow = false;
      obj.receiveShadow = false;

      const src = Array.isArray(obj.material) ? obj.material : [obj.material];
      const out = src.map((m) => {
        if (!m) return m;
        const phys = new THREE.MeshPhysicalMaterial({
          color: m.color ? m.color.clone() : new THREE.Color('#5d7a88'),
          map: m.map || null,
          normalMap: m.normalMap || null,
          roughness: 0.46,
          metalness: 0.0,
          // A thin wet film over the skin: the highlight that reads as "alive
          // and underwater" rather than "untextured low-poly prop".
          clearcoat: 0.65,
          clearcoatRoughness: 0.3,
          side: THREE.FrontSide,
        });
        phys.name = m.name;
        if (tint) {
          if (/top|main|body/i.test(m.name) && tint.top) phys.color.set(tint.top);
          if (/bottom|belly/i.test(m.name) && tint.belly) phys.color.set(tint.belly);
        }
        return phys;
      });
      obj.material = Array.isArray(obj.material) ? out : out[0];
    });
  }

  /* The real extent of a rigged animal.

     THREE.Box3.setFromObject() measures a SkinnedMesh from its *bind-pose
     geometry* box, which on these FBX-converted models is about 0.02 units
     across while the actual animal spans 6-11 units. Sizing off that box made
     targetLength meaningless, so every species came out the wrong size
     relative to the others — a clownfish rendered a quarter the length of a
     dolphin. Bone world positions give the true span. */
  // Control/helper bones that don't sit on the body. The nolanfa marine-mammal
  // rigs (humpback, sperm whale) park UBERROT 16 units above the animal and a
  // WaterSurface bone 13 up; counting them made a 13.5-unit whale measure as
  // 18.5 units *tall* and shrank it to a third of its intended length.
  const RIG_IGNORE = /uberrot|watersurface|rootjoint|^root-|curvecontroller/i;

  function measureRig(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    let bones = 0;
    root.traverse((n) => {
      if (n.isBone && !RIG_IGNORE.test(n.name)) {
        box.expandByPoint(n.getWorldPosition(v));
        bones++;
      }
    });
    if (bones < 2) box.setFromObject(root);
    return box;
  }

  /* Scale an animal to a real length and centre it on its own body.

     Every model in this cast already points nose-first down +Z (verified from
     its tail->head bone vector), which is exactly what Object3D.lookAt aims,
     so nothing here rotates the body. The old code guessed the forward axis
     from the mis-measured box above and sometimes turned animals 90 degrees
     sideways, which is why they swam crabwise across the page.

     `axis` picks which span `length` refers to: body length for swimmers,
     wingspan for a manta. */
  function fitModel(model, { length, axis = 'z' }) {
    const inner = new THREE.Group();
    inner.add(model);

    const size = measureRig(inner).getSize(new THREE.Vector3());
    const span = Math.max(1e-4, axis === 'x' ? size.x : size.z);
    model.scale.multiplyScalar(length / span);

    // Re-measure after scaling, then shift so the body centre sits on the
    // group origin — otherwise the animal pivots around a point out in open
    // water and swings like a hammer-thrower instead of turning.
    const centre = measureRig(inner).getCenter(new THREE.Vector3());
    model.position.sub(centre);

    return inner;
  }

  /* Behaviour-driven clip switching. The nolanfa whales ship real behaviour
     clips (SWIM, FASTER, BREATHE, JUMPSPLASH...), so an animal can log at the
     surface breathing, sprint, or breach instead of looping one tail-flap.
     Cross-fades so the body never pops between poses. Missing clip = no-op,
     so the same behaviour code runs on single-clip models. */
  function playClip(c, name, fade = 0.6) {
    if (!c.mixer) return;
    const next = c.actions[name];
    if (!next || next === c.activeAction) return;
    next.reset();
    next.setEffectiveWeight(1);
    next.play();
    if (c.activeAction) c.activeAction.crossFadeTo(next, fade, false);
    c.activeAction = next;
  }

  /* A swimmer steers: it holds a velocity and turns toward a roaming target
     inside its own patch of water, picking a new one whenever it arrives.
     Nothing in its path repeats, which is the single biggest difference
     between "an animal" and "a sprite on a sine wave" — the previous version
     drove every creature around a fixed ellipse at constant speed, so after
     about eight seconds you could predict it exactly. */
  function createSwimmer({
    speciesKey,
    length,
    axis = 'z',
    proxyRadius = 1.6,
    home,                 // { x, y, z, rx, ry, rz } centre and half-extents
    cruise = 2.0,         // units/sec at an easy pace
    turnRate = 0.6,       // radians/sec it can swing its heading
    bankFactor = 1.6,     // how hard it rolls into a turn
    beatPerSpeed = 1.0,   // tail-beats per unit of speed, for clip timeScale
    pitchLimit = 0.45,    // steepest climb/dive, radians
  }) {
    const wrapper = new THREE.Group();
    wrapper.position.set(
      home.x + (Math.random() - 0.5) * home.rx,
      home.y + (Math.random() - 0.5) * home.ry,
      home.z + (Math.random() - 0.5) * home.rz
    );
    scene.add(wrapper);

    // Invisible generous hit proxy for effortless hover/click interaction
    const proxyGeo = new THREE.SphereGeometry(proxyRadius, 12, 10);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.userData.speciesKey = speciesKey;
    wrapper.add(proxy);
    hitProxies.push(proxy);

    const controller = {
      speciesKey,
      length,
      wrapper,
      proxy,
      mixer: null,
      actions: {},
      activeAction: null,
      exciteTimer: 0,
      // Steering state
      vel: new THREE.Vector3(0, 0, -1).multiplyScalar(cruise),
      target: new THREE.Vector3(),
      home,
      cruise,
      speed: cruise,
      turnRate,
      bankFactor,
      beatPerSpeed,
      pitchLimit,
      bank: 0,
      wander: Math.random() * 100,   // per-animal phase so nothing syncs up
      retarget: 0,
    };
    proxy.userData.controller = controller;
    registerCreature(speciesKey, controller);
    pickNewTarget(controller);
    return controller;
  }

  /* Choose somewhere else in this animal's patch of water to head for. */
  function pickNewTarget(c) {
    const h = c.home;
    c.target.set(
      h.x + (Math.random() - 0.5) * 2 * h.rx,
      h.y + (Math.random() - 0.5) * 2 * h.ry,
      h.z + (Math.random() - 0.5) * 2 * h.rz
    );
    // Arrive, pause a beat, then move on — animals don't flow seamlessly from
    // one heading to the next, they commit to a direction for a while.
    c.retarget = 4 + Math.random() * 7;
  }

  // Load & attach GLTF asset cache
  const gltfCache = new Map();
  function loadGLTF(url) {
    if (!gltfCache.has(url)) {
      gltfCache.set(
        url,
        new Promise((resolve, reject) => {
          loader.load(url, resolve, undefined, reject);
        })
      );
    }
    return gltfCache.get(url);
  }

  function attachGLTFToCreature(controller, gltf, {
    length,
    axis = 'z',
    tint = null,
    animName = null,
    phaseOffset = 0,
  }) {
    const clone = SkeletonUtils.clone(gltf.scene);
    prepareModelMaterials(clone, tint);

    if (gltf.animations && gltf.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(clone);
      controller.mixer = mixer;
      gltf.animations.forEach((clip) => {
        controller.actions[clip.name] = mixer.clipAction(clip);
      });
      const chosenClip =
        (animName && gltf.animations.find((a) => a.name.includes(animName))) ||
        gltf.animations[0];
      const primary = controller.actions[chosenClip.name];
      // Offset each animal into a different part of the swim cycle, or a pod
      // flaps in lockstep like a chorus line.
      primary.time = (phaseOffset % 1) * chosenClip.duration;
      primary.play();
      controller.activeAction = primary;
      mixer.update(0);
      mixers.push({ mixer, controller });
    }

    // wrapper -> rootMotion -> inner (fitted) -> model. Clips that move the
    // whole body (a breach) are re-shaped through rootMotion; see
    // beginSurfaceClip. It sits at the origin the rest of the time.
    const inner = fitModel(clone, { length, axis });
    const rootMotion = new THREE.Group();
    rootMotion.add(inner);
    controller.wrapper.add(rootMotion);
    controller.inner = inner;
    controller.rootMotion = rootMotion;
    controller.length = length;
    inner.traverse((n) => {
      if (!controller.bodyBone && n.isBone && /^body_/i.test(n.name)) controller.bodyBone = n;
    });
    controller.ready = true;
  }

  /* Read what an authored surface clip actually does, in this animal's own
     fitted units: where the clip's waterline sits against the body, where the
     body starts, how high it peaks, and how hard the arc bends over the top
     (its "gravity"). Done once per clip on a throwaway mixer, so the numbers
     follow the model instead of being typed in by hand. */
  function measureSurfaceClip(c, name) {
    const action = c.actions[name];
    if (!action || !c.bodyBone) return null;
    let water = null;
    c.inner.traverse((n) => {
      if (!water && n.isBone && /^watersurface/i.test(n.name)) water = n;
    });
    if (!water) return null;

    const clip = action.getClip();
    const root = c.inner.children[0];
    const mx = new THREE.AnimationMixer(root);
    mx.clipAction(clip).play();
    const v = new THREE.Vector3();
    const N = 120;
    const ys = [];
    const zs = [];
    let waterY = 0;
    for (let i = 0; i <= N; i++) {
      mx.setTime((i / N) * clip.duration);
      c.inner.updateMatrixWorld(true);
      c.inner.worldToLocal(c.bodyBone.getWorldPosition(v));
      ys.push(v.y);
      zs.push(v.z);
      waterY = c.inner.worldToLocal(water.getWorldPosition(v)).y;
    }
    mx.stopAllAction();   // hands the bones back to the live mixer
    mx.uncacheRoot(root);

    let pk = 0;
    ys.forEach((y, i) => { if (y > ys[pk]) pk = i; });
    // Second difference across the apex = downward acceleration there
    const step = clip.duration / N;
    const k = 5;
    let gPeak = 0;
    if (pk - k >= 0 && pk + k <= N) {
      gPeak = -(ys[pk + k] - 2 * ys[pk] + ys[pk - k]) / ((k * step) * (k * step));
    }
    return { name, duration: clip.duration, waterY, y0: ys[0], z0: zs[0], peakY: ys[pk], gPeak };
  }

  /* ── The cast ──────────────────────────────────────────────────────────

     Sizes are in world units against the vessel's 13.5-unit hull, which
     stands in for a ~20 m boat, so roughly 0.68 units per metre. Getting
     these *relative* sizes right is what sells the scene: a blue whale that
     out-measures the boat, dolphins barely a tenth its length. The previous
     cast had them all within a few units of each other.

     Species are the ones actually seen on this route off southern Sri Lanka.
     The clownfish and mandarin fish that used to swim here are reef-aquarium
     species with cartoon eyes — wrong ocean, wrong scale (a 11 cm fish would
     be an invisible speck out here), and the least convincing thing on
     screen. The distant bait ball below replaces them. */
  const leadWhale = createSwimmer({
    speciesKey: 'whale',
    length: 16.0,                       // ~24 m blue whale
    proxyRadius: 6.0,
    // Deliberately the furthest-out animal. At 16 units it is longer than the
    // boat, so anywhere near the camera it stops being a whale and becomes a
    // dark wall across the middle of someone's reading. Held back here it
    // reads the way a real one does from a boat: enormous, and a long way off.
    home: { x: -2, y: -5.0, z: -38, rx: 15, ry: 6, rz: 7 },
    cruise: 1.25,                       // slow and unhurried: they are huge
    turnRate: 0.17,                     // a wide, heavy turning circle
    bankFactor: 1.1,
    beatPerSpeed: 0.85,
    pitchLimit: 0.38,
  });
  const calfWhale = createSwimmer({
    speciesKey: 'whale',
    length: 6.4,                        // yearling calf, keeps station on mum
    proxyRadius: 2.6,
    home: { x: -2, y: -5.0, z: -38, rx: 15, ry: 6, rz: 7 },   // spawns beside its mother
    cruise: 1.4,
    turnRate: 0.3,
    bankFactor: 1.3,
    beatPerSpeed: 1.25,
    pitchLimit: 0.5,
  });

  const dolphins = Array.from({ length: 6 }, () =>
    createSwimmer({
      speciesKey: 'dolphin',
      length: 1.45,                     // ~2.1 m spinner dolphin
      proxyRadius: 1.1,
      home: { x: 1, y: 4.6, z: -14, rx: 13, ry: 2.2, rz: 7 },
      cruise: 3.6,
      turnRate: 1.5,
      bankFactor: 2.4,
      beatPerSpeed: 1.0,
      pitchLimit: 0.75,
    })
  );

  const mantas = Array.from({ length: 2 }, () =>
    createSwimmer({
      speciesKey: 'manta',
      length: 3.4,                      // ~5 m wingspan, so measure across X
      axis: 'x',
      proxyRadius: 2.0,
      home: { x: 0, y: -10.5, z: -22, rx: 13, ry: 3.5, rz: 8 },
      cruise: 1.5,
      turnRate: 0.42,
      bankFactor: 2.0,                  // mantas bank hard, it reads as flight
      beatPerSpeed: 0.7,
      pitchLimit: 0.5,
    })
  );

  const reefShark = createSwimmer({
    speciesKey: 'shark',
    length: 2.05,                       // ~3 m
    proxyRadius: 1.5,
    home: { x: 0, y: -17, z: -19, rx: 12, ry: 2.5, rz: 7 },
    cruise: 2.1,
    turnRate: 0.7,
    bankFactor: 1.4,
    beatPerSpeed: 1.15,
    pitchLimit: 0.4,
  });

  /* ── Second wave: the other whales of the Mirissa shelf ───────────────
     Humpback (14 m), a sperm whale social unit (11 m adult + juvenile), and
     a transient orca pod. All CC-BY, under 1 MB each, and loaded only once
     the core cast is in and the browser is idle, so they never compete with
     the page itself. Phones get one of each.

     Each has a beat of its own rather than all sharing one patch of water:
     the humpback surfaces and breaches near the top of the frame, the sperm
     whales spend most of their time deep and only come up to log and
     fluke-dive, and the orcas aren't resident at all — they sweep through
     every minute or so and are gone, which is exactly how an orca sighting
     happens. Any single frame stays believable; the whole cycle is busy. */
  const humpback = createSwimmer({
    speciesKey: 'humpback',
    length: 9.5,                        // ~14 m
    proxyRadius: 4.2,
    home: { x: 12, y: -1.5, z: -30, rx: 11, ry: 3.5, rz: 7 },
    cruise: 1.5,
    turnRate: 0.24,
    bankFactor: 1.3,
    beatPerSpeed: 0.55,                 // the nolanfa SWIM clip is a quick 0.83 s
    pitchLimit: 0.4,
  });

  const spermWhales = [7.5, 5.2].slice(0, lowPower ? 1 : 2).map((len, i) =>
    createSwimmer({
      speciesKey: 'sperm',
      length: len,                      // adult female ~11 m, juvenile ~7.5 m
      proxyRadius: len * 0.42,
      home: { x: -17, y: -14, z: -27, rx: 8, ry: 3, rz: 6 },
      cruise: i === 0 ? 1.3 : 1.45,
      turnRate: 0.3,
      bankFactor: 1.1,
      beatPerSpeed: 0.5,
      pitchLimit: 0.55,                 // they dive steeply
    })
  );

  const orcaPod = [5.4, 4.1, 3.9].slice(0, lowPower ? 1 : 3).map((len) =>
    createSwimmer({
      speciesKey: 'orca',
      length: len,                      // bull ~8 m, cows ~6 m
      proxyRadius: len * 0.45,
      // Off-stage right, in a lane shallow enough to put a fin up mid-pass
      // and behind the dolphins' patch so the two don't tangle
      home: { x: 58, y: 3.0, z: -26, rx: 4, ry: 1.5, rz: 5 },
      cruise: 3.0,                      // fastest thing in the water
      turnRate: 0.55,
      bankFactor: 1.6,
      beatPerSpeed: 0.85,
      pitchLimit: 0.4,
    })
  );
  // Start them off-stage, not swimming in from the middle of the scene
  orcaPod.forEach((o, i) => o.wrapper.position.set(60 + i * 3, 3 + i * 0.5, -26 + i * 2.5));

  const allSwimmers = [
    leadWhale, calfWhale, ...dolphins, ...mantas, reefShark,
    humpback, ...spermWhales, ...orcaPod,
  ];

  // Load the cast. Each GLB is fetched once and shared across every instance
  // of that species through SkeletonUtils.clone.
  Promise.all([
    loadGLTF('/models/whale.glb').then((gltf) => {
      attachGLTFToCreature(leadWhale, gltf, {
        length: 16.0,
        tint: { top: '#223845', belly: '#6d828c' },
        phaseOffset: 0.05,
      });
      attachGLTFToCreature(calfWhale, gltf, {
        length: 6.4,
        tint: { top: '#27404d', belly: '#748a93' },
        phaseOffset: 0.48,
      });
    }),
    loadGLTF('/models/dolphin.glb').then((gltf) => {
      dolphins.forEach((d, idx) => {
        attachGLTFToCreature(d, gltf, {
          length: 1.45,
          tint: { top: '#2f4a57', belly: '#9fb3ba' },
          phaseOffset: idx * 0.17,
        });
      });
    }),
    loadGLTF('/models/manta-ray.glb').then((gltf) => {
      mantas.forEach((m, idx) => {
        attachGLTFToCreature(m, gltf, {
          length: 3.4,
          axis: 'x',
          tint: { top: '#162834', belly: '#aebfc6' },
          phaseOffset: idx * 0.45,
        });
      });
    }),
    loadGLTF('/models/shark.glb').then((gltf) => {
      attachGLTFToCreature(reefShark, gltf, {
        length: 2.05,
        tint: { top: '#3a4850', belly: '#98a7ad' },
        phaseOffset: 0.2,
      });
    }),
  ]).catch((err) => {
    console.warn('Some 3D models could not load:', err);
  }).then(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 700));
    idle(loadSecondWave, { timeout: 4000 });
  });

  function loadSecondWave() {
    const warn = (what) => (err) => console.warn(`${what} could not load:`, err);

    loadGLTF('/models/humpback-whale.glb').then((gltf) => {
      attachGLTFToCreature(humpback, gltf, { length: humpback.length, animName: 'SWIM-', phaseOffset: 0.3 });
      humpback.clips = {
        swim: 'SWIM-delphinidae',
        breathe: measureSurfaceClip(humpback, 'BREATHE-delphinidae'),
        breach: measureSurfaceClip(humpback, 'JUMP-delphinidae'),
      };
    }).catch(warn('Humpback'));

    loadGLTF('/models/sperm-whale.glb').then((gltf) => {
      spermWhales.forEach((s, i) => {
        attachGLTFToCreature(s, gltf, { length: s.length, animName: 'SWIM-', phaseOffset: 0.1 + i * 0.37 });
        s.clips = {
          swim: 'SWIM-delphinidae',
          breathe: measureSurfaceClip(s, 'BREATHE-delphinidae'),
        };
      });
    }).catch(warn('Sperm whale'));

    loadGLTF('/models/orca.glb').then((gltf) => {
      orcaPod.forEach((o, i) => {
        attachGLTFToCreature(o, gltf, { length: o.length, phaseOffset: i * 0.31 });
      });
    }).catch(warn('Orca'));
  }

  // =========================================================================
  // 3b. SWIMMING BEHAVIOUR
  // =========================================================================
  const SURFACE_Y = 7.6;               // matches the ocean surface plane below
  const FORWARD = new THREE.Vector3(0, 0, 1);
  const _steer = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _toTarget = new THREE.Vector3();
  const _podCentre = new THREE.Vector3();
  const _away = new THREE.Vector3();
  const _look = new THREE.Vector3();

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  /* One animal, one frame: steer toward its target, cap how fast it can turn,
     then point the body down its own velocity and roll into the turn.

     Banking is the detail that makes a turn look like an animal rather than a
     model on a turntable — nothing alive changes direction without leaning
     into it. Roll is derived from the measured rate of heading change, so it
     falls out of the motion instead of being animated on top of it. */
  function updateSwimmer(c, dt) {
    c.retarget -= dt;
    _toTarget.subVectors(c.target, c.wrapper.position);
    const dist = _toTarget.length();
    if (dist < Math.max(2.5, c.cruise) || c.retarget <= 0) {
      pickNewTarget(c);
      _toTarget.subVectors(c.target, c.wrapper.position);
    }

    // Desired velocity, plus a slow wander so straight runs still breathe
    c.wander += dt * 0.6;
    const wanderAmp = c.cruise * 0.22;
    _steer.copy(_toTarget).normalize().multiplyScalar(c.speed);
    _steer.x += Math.sin(c.wander * 0.9) * wanderAmp;
    _steer.y += Math.sin(c.wander * 0.53 + 1.7) * wanderAmp * 0.5;
    _steer.z += Math.cos(c.wander * 0.77) * wanderAmp;

    // Turn-rate limit: a blue whale cannot pivot like a dolphin
    _steer.sub(c.vel);
    const maxSteer = c.turnRate * c.speed * dt * 3.0;
    if (_steer.lengthSq() > maxSteer * maxSteer) _steer.setLength(maxSteer);
    c.vel.add(_steer);

    // Hold a sane speed, and never let velocity collapse to zero — that would
    // leave the body pointing nowhere and the model snapping about
    const sp = c.vel.length();
    const want = c.speed * (c.exciteTimer > 0 ? 1.7 : 1.0);
    if (sp < 1e-3) c.vel.set(0, 0, -want);
    else c.vel.multiplyScalar(THREE.MathUtils.lerp(sp, want, 0.08) / sp);

    c.wrapper.position.addScaledVector(c.vel, dt);

    // Keep the climb angle believable
    _fwd.copy(c.vel).normalize();
    const horiz = Math.hypot(_fwd.x, _fwd.z);
    if (horiz > 1e-4) {
      const maxY = Math.tan(c.pitchLimit) * horiz;
      if (Math.abs(_fwd.y) > maxY) {
        _fwd.y = Math.sign(_fwd.y) * maxY;
        _fwd.normalize();
      }
    }

    // Point nose-first down the velocity (+Z is forward on every model here)
    _look.copy(c.wrapper.position).add(_fwd);
    c.wrapper.lookAt(_look);

    // Roll into the turn, from the measured rate of heading change
    const heading = Math.atan2(_fwd.x, _fwd.z);
    if (c.prevHeading === undefined) c.prevHeading = heading;
    const turn = wrapAngle(heading - c.prevHeading) / Math.max(dt, 1e-4);
    c.prevHeading = heading;
    const wantBank = THREE.MathUtils.clamp(turn * c.bankFactor * 0.5, -1.2, 1.2);
    c.bank += (wantBank - c.bank) * Math.min(1, dt * 2.5);
    c.wrapper.rotateZ(c.bank);

    // Tail-beat follows swimming speed. Without this the animal "skates": the
    // body loops a fixed-rate flap while it visibly speeds up and slows down.
    if (c.activeAction) {
      const beat = (c.vel.length() / c.cruise) * c.beatPerSpeed;
      c.activeAction.setEffectiveTimeScale(THREE.MathUtils.clamp(beat, 0.35, 3.2));
    }
  }

  /* Whales come up to breathe. Every half-minute or so the pair climbs to
     just under the surface, blows, then dives back into the dark. It is the
     single most recognisable thing a whale does, and it gives the hero animal
     a reason to cross the frame instead of circling forever. */
  let breathTimer = 12;
  let breathing = 0;

  function updateWhaleBreathing(dt) {
    if (breathing > 0) {
      breathing -= dt;
      leadWhale.target.y = SURFACE_Y - 1.6;
      calfWhale.target.y = SURFACE_Y - 1.2;
      // Break the surface: blow spray on the way through
      if (leadWhale.wrapper.position.y > SURFACE_Y - 3.2 && Math.random() < dt * 1.4) {
        spawnBubbleBurst(leadWhale.wrapper.position, 10);
      }
      if (breathing <= 0) {
        breathTimer = 26 + Math.random() * 22;
        leadWhale.target.y = leadWhale.home.y - leadWhale.home.ry * 0.7;
      }
      return;
    }
    breathTimer -= dt;
    if (breathTimer <= 0) breathing = 9 + Math.random() * 5;
  }

  /* The calf keeps station off its mother's flank rather than roaming its own
     patch — cow/calf pairs travel glued together. */
  function updateCalf(dt) {
    const m = leadWhale.wrapper;
    calfWhale.target
      .set(-8.0, -3.0, -5.0)          // off the flank, scaled to the mother
      .applyQuaternion(m.quaternion)
      .add(m.position);
    calfWhale.retarget = 1;
    updateSwimmer(calfWhale, dt);
  }

  /* Dolphins travel as a pod and porpoise: a burst of speed, a shallow leap
     clear of the surface, then back under. */
  let leapTimer = 6;

  function updateDolphins(dt) {
    _podCentre.set(0, 0, 0);
    dolphins.forEach((d) => _podCentre.add(d.wrapper.position));
    _podCentre.divideScalar(dolphins.length);

    leapTimer -= dt;
    const leaping = leapTimer < 0 && leapTimer > -2.6;
    if (leapTimer < -2.6) leapTimer = 7 + Math.random() * 9;

    dolphins.forEach((d, i) => {
      // Cohesion: drift each target toward the pod, so they stay a pod
      // instead of six animals that happen to share the same water
      d.target.lerp(_podCentre, 0.012);

      // Separation: shove apart anyone who gets too close
      dolphins.forEach((o) => {
        if (o === d) return;
        _away.subVectors(d.wrapper.position, o.wrapper.position);
        const dd = _away.lengthSq();
        if (dd < 2.2 && dd > 1e-5) {
          d.vel.addScaledVector(_away.normalize(), (2.2 - dd) * dt * 5.0);
        }
      });

      if (leaping && i % 2 === 0) {
        d.target.y = SURFACE_Y + 1.4;     // arc clear of the water
        d.exciteTimer = Math.max(d.exciteTimer, 0.5);
      }
      updateSwimmer(d, dt);
    });
  }

  // =========================================================================
  // 3b-ii. SURFACE BEHAVIOURS: AUTHORED CLIPS, TAMED
  // =========================================================================
  /* The humpback and sperm whale ship real behaviour clips. Two are used,
     and both were made for a game, so both are corrected before use:

     BREATHE is a textbook surfacing roll: up from 5 units down, back breaks
     the surface, arches to -52 degrees nose-down and dives. Used as
     authored, slowed from 1.7 s to a real whale's 6-9 s.

     JUMP is a full breach, but it moonwalks: the body slides 9.5 units
     *backwards* while pitching up, then 11.5 more backwards underwater at
     the end to get back to its start pose. Its horizontal root motion is
     cancelled and replaced by the whale's own forward speed. Its arc also
     puts the body centre 1.2 body-lengths above the water, a five-storey
     leap; real full breaches clear about 0.45, so the vertical is scaled
     down. Then the playback rate comes from gravity: whatever curvature
     the scaled arc has over the top, the clip runs at the speed that makes
     it 9.81 m/s^2 at this scene's 0.68 units per metre. At the authored
     rate a breach is over in 1.4 s and reads as a toy; at real gravity it
     hangs for about two seconds and comes down like thirty tonnes. */
  const UNITS_PER_M = 0.68;
  const G_WORLD = 9.81 * UNITS_PER_M;
  const _yAxis = new THREE.Vector3(0, 1, 0);
  const _levelQ = new THREE.Quaternion();
  const _bodyL = new THREE.Vector3();
  const _bodyW = new THREE.Vector3();
  const _fx = new THREE.Vector3();

  function spawnSurfaceRing(pos, size) {
    spawnSonarRipple(pos, '#cfeef2', size);
    // Sonar rings face the camera; an impact ring lies on the water.
    const ring = activeRipples[activeRipples.length - 1];
    ring.flat = true;
    ring.mesh.rotation.set(-Math.PI / 2, 0, 0);
  }

  /* Start an authored clip with the whale levelled, its clip waterline on
     the real one, and carrying on forward.
       peakAboveWater  body lengths the centre should clear the water by;
                       turns on vertical scaling and gravity timing
       timeScale       otherwise, plain playback rate
       cancelZ         strip the clip's own fore-aft root motion
       speed           forward pace through the clip, units/s
       pauseAt/For     hold the clip at this fraction for this many seconds
       onDone          called once the whale is swimming again */
  function beginSurfaceClip(c, info, opts) {
    if (!info || !c.actions[info.name]) return false;
    let alpha = 1;
    let timeScale = opts.timeScale || 1;
    if (opts.peakAboveWater != null && info.gPeak > 0) {
      const start = info.y0 - info.waterY;              // negative: starts under
      const want = opts.peakAboveWater * c.length;
      alpha = THREE.MathUtils.clamp((want - start) / (info.peakY - info.y0), 0.2, 1);
      timeScale = Math.sqrt(G_WORLD / (alpha * info.gPeak));
    }
    const heading = Math.atan2(c.vel.x, c.vel.z);
    c.act = {
      info,
      alpha,
      heading,
      cancelZ: !!opts.cancelZ,
      speed: opts.speed != null ? opts.speed : c.cruise * 0.5,
      t: 0,
      dur: info.duration / timeScale + (opts.pauseFor || 0),
      baseY: SURFACE_Y - info.waterY,
      pauseAt: opts.pauseAt != null ? opts.pauseAt * info.duration : null,
      pauseLeft: opts.pauseFor || 0,
      held: false,
      blowIn: 1.2,
      wasAbove: false,
      onDone: opts.onDone || null,
    };
    const action = c.actions[info.name];
    playClip(c, info.name, 0.5);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(timeScale);
    return true;
  }

  function updateSurfaceClip(c, dt) {
    const a = c.act;
    const action = c.actions[a.info.name];
    a.t += dt;

    // Level out to yaw only: a breach launched out of a banked turn would
    // leave the water sideways.
    _levelQ.setFromAxisAngle(_yAxis, a.heading);
    c.wrapper.quaternion.slerp(_levelQ, Math.min(1, dt * 3));

    // Ease onto the clip's waterline; keep moving forward at our own pace
    // (logging whales drift, they don't stop dead).
    const pace = a.held ? a.speed * 0.25 : a.speed;
    c.wrapper.position.y += (a.baseY - c.wrapper.position.y) * Math.min(1, dt * 1.2);
    c.wrapper.position.x += Math.sin(a.heading) * pace * dt;
    c.wrapper.position.z += Math.cos(a.heading) * pace * dt;

    // Logging: freeze the clip at the surface and let the swell move the body
    if (a.pauseAt != null && !a.held && action.time >= a.pauseAt) {
      action.paused = true;
      a.held = true;
    }
    if (a.held) {
      a.pauseLeft -= dt;
      c.rootMotion.position.y = Math.sin(a.t * 0.9) * c.length * 0.012;
      c.rootMotion.rotation.z = Math.sin(a.t * 0.55 + 1) * 0.03;
      a.blowIn -= dt;
      if (a.blowIn <= 0) {
        // Sperm whales blow forward-left from the tip of the head
        _fx.set(-0.08 * c.length, 0, 0.46 * c.length);
        c.wrapper.localToWorld(_fx);
        _fx.y = SURFACE_Y - 0.15;
        spawnBubbleBurst(_fx, 9);
        a.blowIn = 4.5 + Math.random() * 3;
      }
      if (a.pauseLeft <= 0) {
        action.paused = false;
        a.held = false;
        a.pauseAt = null;
        c.rootMotion.rotation.z = 0;
      }
    } else if (c.bodyBone) {
      // Re-shape the clip's own root motion (see the note above). Read in
      // the fitted model's space, so this frame's offset doesn't feed back.
      c.inner.worldToLocal(c.bodyBone.getWorldPosition(_bodyL));
      c.rootMotion.position.set(
        0,
        -(1 - a.alpha) * (_bodyL.y - a.info.y0),
        a.cancelZ ? -(_bodyL.z - a.info.z0) : 0
      );
    }

    // White water where the body leaves the surface, and the crash on the
    // way back in: seen from below, a re-entry is an explosion of bubbles.
    if (c.bodyBone) {
      c.bodyBone.getWorldPosition(_bodyW);
      const above = _bodyW.y > SURFACE_Y;
      if (above !== a.wasAbove) {
        a.wasAbove = above;
        _fx.set(_bodyW.x, SURFACE_Y - 0.4, _bodyW.z);
        if (above) {
          spawnBubbleBurst(_fx, 16);
        } else {
          const along = c.length * 0.3;
          for (let k = -1; k <= 1; k++) {
            spawnBubbleBurst(
              _fx.clone().add(new THREE.Vector3(Math.sin(a.heading) * along * k, -0.6, Math.cos(a.heading) * along * k)),
              lowPower ? 14 : 26
            );
          }
          spawnSurfaceRing(_fx, c.length * 1.1);
        }
      }
    }

    if (a.t >= a.dur) {
      c.act = null;
      action.paused = false;
      c.rootMotion.position.set(0, 0, 0);
      c.rootMotion.rotation.set(0, 0, 0);
      // Hand back to steering exactly where the clip left the body
      c.vel.set(Math.sin(a.heading), 0, Math.cos(a.heading)).multiplyScalar(c.cruise);
      c.prevHeading = a.heading;
      c.bank = 0;
      playClip(c, c.clips.swim, 0.8);
      if (a.onDone) a.onDone();
    }
  }

  /* Swim up to where a clip can start: at its waterline depth, heading
     on. True once there, or once it has tried long enough that the clip's
     own easing can absorb what's left. */
  function approachSurface(c, info, dt) {
    c.approachT = (c.approachT || 0) + dt;
    const wantY = SURFACE_Y - info.waterY;
    _fx.set(c.vel.x, 0, c.vel.z);
    if (_fx.lengthSq() < 1e-6) _fx.set(0, 0, 1);
    _fx.normalize();
    c.target.copy(c.wrapper.position).addScaledVector(_fx, c.cruise * 6);
    c.target.y = wantY;
    c.retarget = 2;
    updateSwimmer(c, dt);
    // A sperm whale climbing from 18 units down needs ~27 s at its pitch
    // limit, so give up waiting only once it is nearly there; otherwise the
    // clip's easing would haul it the rest of the way up in a second.
    const dy = Math.abs(c.wrapper.position.y - wantY);
    if (dy < c.length * 0.08 || (c.approachT > 18 && dy < c.length * 0.3) || c.approachT > 60) {
      c.approachT = 0;
      return true;
    }
    return false;
  }

  /* Humpback: surfaces to breathe every half-minute or so, and breaches —
     sometimes in bouts of two or three, which is what humpbacks actually do.
     The first breach comes early, while the visitor is still near the top of
     the page with the surface in shot. Nobody who has asked the OS to cut
     motion gets a 30-tonne animal launched at them: they get the roll. */
  let humpbackTimer = 9;
  let humpbackPlan = prefersReducedMotion ? 'breathe' : 'breach';
  let breachBout = 0;

  function updateHumpback(dt) {
    const h = humpback;
    if (!h.ready || !h.clips) { updateSwimmer(h, dt); return; }
    if (h.act) { updateSurfaceClip(h, dt); return; }

    if (humpbackTimer > 0) {
      humpbackTimer -= dt;
      updateSwimmer(h, dt);
      return;
    }
    const info = h.clips[humpbackPlan];
    if (!info) { humpbackTimer = 20; humpbackPlan = 'breathe'; return; }
    if (!approachSurface(h, info, dt)) return;

    if (humpbackPlan === 'breach') {
      beginSurfaceClip(h, info, { peakAboveWater: 0.45, cancelZ: true, speed: 2.4 });
    } else {
      beginSurfaceClip(h, info, { timeScale: info.duration / 6.5, speed: h.cruise * 0.6 });
    }

    // Plan the next one
    if (breachBout > 0) {
      breachBout -= 1;
      humpbackPlan = 'breach';
      humpbackTimer = 4 + Math.random() * 5;
    } else {
      const breach = !prefersReducedMotion && Math.random() < 0.4;
      humpbackPlan = breach ? 'breach' : 'breathe';
      if (breach && Math.random() < 0.45) breachBout = Math.random() < 0.4 ? 2 : 1;
      humpbackTimer = 28 + Math.random() * 24;
    }
  }

  /* Sperm whales: the deep divers. Mirissa's are mostly social units of
     females and young. Long dives in the dark; then up, a quarter of a
     minute logging motionless at the surface blowing every few seconds,
     then the fluke-up dive and gone again. The juvenile keeps station off
     the adult's flank and follows each move a beat late. */
  let spermTimer = 16;
  let spermPhase = 'deep';            // 'deep' | 'rise' | 'surface'

  function updateSpermWhales(dt) {
    if (!spermWhales.length) return;
    const lead = spermWhales[0];
    const young = spermWhales[1];

    spermWhales.forEach((s, i) => {
      if (s.act) { updateSurfaceClip(s, dt); return; }

      if (s === young && spermPhase !== 'surface') {
        // Station off the adult's flank
        lead.wrapper.updateMatrixWorld();
        young.target.set(-5.5, 0.6, -3.5).applyMatrix4(lead.wrapper.matrixWorld);
        young.retarget = 1;
      }

      // Each whale surfaces once per cycle, on its own schedule within it
      const inRise = spermPhase !== 'deep' && s.ready && s.clips && s.clips.breathe && !s.cycleDone;
      if (inRise && !s.surfaced) {
        if (approachSurface(s, s.clips.breathe, dt)) {
          s.surfaced = true;
          beginSurfaceClip(s, s.clips.breathe, {
            timeScale: s.clips.breathe.duration / 8.5,
            pauseAt: 0.47,                 // level, back awash: logging
            pauseFor: 15 + Math.random() * 6 + i * 2.5,
            speed: s.cruise * 0.45,
            onDone: () => {
              s.surfaced = false;
              s.cycleDone = true;
              pickNewTarget(s);
              if (i === 0) { spermPhase = 'deep'; spermTimer = 45 + Math.random() * 30; }
            },
          });
        }
        return;
      }
      updateSwimmer(s, dt);
    });

    if (spermPhase === 'deep') {
      spermTimer -= dt;
      if (spermTimer <= 0) {
        spermPhase = 'rise';
        spermWhales.forEach((s) => { s.cycleDone = false; });
      }
    } else if (spermPhase === 'rise' && lead.act) {
      spermPhase = 'surface';
    }
  }

  /* Orcas are transients here, not residents. The pod holds off-stage, then
     every minute or so sweeps across the scene at speed and is gone. Halfway
     across, each animal rises until its dorsal fin cuts the surface — the
     image anyone who has seen orcas from a boat remembers. */
  let orcaTimer = 24;
  let orcaSide = 1;
  const _orcaCentre = new THREE.Vector3();

  function updateOrcas(dt) {
    if (!orcaPod.length) return;
    orcaTimer -= dt;
    if (orcaTimer <= 0) {
      orcaSide = -orcaSide;
      orcaPod.forEach((o) => {
        o.home.x = 58 * orcaSide;
        o.finDone = false;
        pickNewTarget(o);
      });
      orcaTimer = 55 + Math.random() * 35;
    }

    _orcaCentre.set(0, 0, 0);
    orcaPod.forEach((o) => _orcaCentre.add(o.wrapper.position));
    _orcaCentre.divideScalar(orcaPod.length);

    orcaPod.forEach((o) => {
      // Run straight for the far side instead of loitering on arrival
      o.target.x = o.home.x;
      o.retarget = Math.max(o.retarget, 1);
      o.target.lerp(_orcaCentre, 0.01);
      orcaPod.forEach((p) => {
        if (p === o) return;
        _away.subVectors(o.wrapper.position, p.wrapper.position);
        const d2 = _away.lengthSq();
        const min = (o.length + p.length) * 0.5;
        if (d2 < min * min && d2 > 1e-5) {
          o.vel.addScaledVector(_away.normalize(), (min - Math.sqrt(d2)) * dt * 2.2);
        }
      });
      // Fin up as it passes through the middle of the scene
      const x = o.wrapper.position.x;
      if (!o.finDone && Math.abs(x) < 24) {
        o.finT = 5.5;
        o.finDone = true;
      }
      if (o.finT > 0) {
        o.finT -= dt;
        o.target.y = SURFACE_Y - o.length * 0.16;
      } else if (o.finDone) {
        o.target.y = o.home.y;
      }
      updateSwimmer(o, dt);
    });
  }

  /* Big animals of different species must never pass through one another —
     nothing breaks the illusion faster. Same-species groups handle their
     own spacing, and anything mid-clip is left to its clip. */
  const bigAnimals = [leadWhale, humpback, ...spermWhales, ...orcaPod];

  function keepApart(dt) {
    for (let i = 0; i < bigAnimals.length; i++) {
      for (let j = i + 1; j < bigAnimals.length; j++) {
        const a = bigAnimals[i];
        const b = bigAnimals[j];
        if (a.speciesKey === b.speciesKey || a.act || b.act) continue;
        _away.subVectors(a.wrapper.position, b.wrapper.position);
        const min = (a.length + b.length) * 0.6;
        const d2 = _away.lengthSq();
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = ((min - d) / min) * dt * 2.0;
          _away.divideScalar(d);
          a.vel.addScaledVector(_away, push * a.cruise);
          b.vel.addScaledVector(_away, -push * b.cruise);
        }
      }
    }
  }

  // =========================================================================
  // 3c. DISTANT BAIT BALL
  // =========================================================================
  /* What you actually see shoaling in open water: a dense cloud of small
     silver fish, far enough off that only the mass and its shimmer read.
     Instanced, so 180 of them cost a single draw call. */
  const BAIT_COUNT = lowPower ? 90 : 180;
  const baitGeo = new THREE.ConeGeometry(0.055, 0.26, 4);
  baitGeo.rotateX(Math.PI * 0.5);        // lie the cone along +Z, nose forward
  const baitMat = new THREE.MeshStandardMaterial({
    color: '#7e95a0',
    roughness: 0.35,
    metalness: 0.25,
  });
  const baitBall = new THREE.InstancedMesh(baitGeo, baitMat, BAIT_COUNT);
  baitBall.frustumCulled = false;
  baitBall.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(baitBall);

  const baitSeed = Array.from({ length: BAIT_COUNT }, () => ({
    a: Math.random() * Math.PI * 2,
    b: Math.random() * Math.PI * 2,
    r: 1.1 + Math.random() * 2.6,
    s: 0.75 + Math.random() * 0.5,
  }));
  const _bm = new THREE.Matrix4();
  const _bq = new THREE.Quaternion();
  const _bp = new THREE.Vector3();
  const _bAhead = new THREE.Vector3();
  const _bs = new THREE.Vector3(1, 1, 1);
  const baitCentre = new THREE.Vector3(-13, -8.5, -30);

  function updateBaitBall(elapsed) {
    // The whole ball drifts, while each fish orbits inside it
    baitCentre.set(
      -13 + Math.sin(elapsed * 0.07) * 7,
      -8.5 + Math.sin(elapsed * 0.05 + 1.3) * 2.2,
      -30 + Math.cos(elapsed * 0.06) * 6
    );

    for (let i = 0; i < BAIT_COUNT; i++) {
      const f = baitSeed[i];
      const t = elapsed * f.s;
      _bp.set(
        baitCentre.x + Math.cos(t * 0.9 + f.a) * f.r,
        baitCentre.y + Math.sin(t * 1.3 + f.b) * f.r * 0.55,
        baitCentre.z + Math.sin(t * 0.8 + f.a * 1.7) * f.r
      );
      // Face the direction of travel: sample the same orbit a moment ahead
      const t2 = t + 0.05;
      _bAhead.set(
        baitCentre.x + Math.cos(t2 * 0.9 + f.a) * f.r,
        baitCentre.y + Math.sin(t2 * 1.3 + f.b) * f.r * 0.55,
        baitCentre.z + Math.sin(t2 * 0.8 + f.a * 1.7) * f.r
      );
      _bAhead.sub(_bp);
      if (_bAhead.lengthSq() > 1e-8) {
        _bq.setFromUnitVectors(FORWARD, _bAhead.normalize());
      }
      _bm.compose(_bp, _bq, _bs);
      baitBall.setMatrixAt(i, _bm);
    }
    baitBall.instanceMatrix.needsUpdate = true;
  }

  // =========================================================================
  // 4. MIRISSA JETLINER UPPER-DECK VESSEL SILHOUETTE
  // =========================================================================
  const vesselGroup = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: '#0b222e', roughness: 0.55, metalness: 0.35 });
  const deckMat = new THREE.MeshStandardMaterial({ color: '#143c4f', roughness: 0.45, metalness: 0.25 });
  const glowAmberMat = new THREE.MeshBasicMaterial({ color: '#f3a35c', transparent: true, opacity: 0.9 });

  const hullShape = new THREE.BoxGeometry(1.1, 1.2, 13.5);
  const leftHull = new THREE.Mesh(hullShape, hullMat);
  leftHull.position.set(-1.6, -0.3, 0);
  const rightHull = new THREE.Mesh(hullShape, hullMat);
  rightHull.position.set(1.6, -0.3, 0);

  const bowGeo = new THREE.ConeGeometry(0.62, 2.8, 8);
  bowGeo.rotateX(Math.PI * 0.5);
  const leftBow = new THREE.Mesh(bowGeo, hullMat);
  leftBow.position.set(-1.6, -0.25, 8.1);
  const rightBow = new THREE.Mesh(bowGeo, hullMat);
  rightBow.position.set(1.6, -0.25, 8.1);

  const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.5, 11.8), deckMat);
  mainDeck.position.set(0, 0.55, -0.2);
  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 9.5), deckMat);
  upperDeck.position.set(0, 1.85, -0.5);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.1, 5.8), hullMat);
  cabin.position.set(0, 1.2, 0.8);

  const navStripL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 7.6), glowAmberMat);
  navStripL.position.set(-2.12, 1.85, -0.5);
  const navStripR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 7.6), glowAmberMat);
  navStripR.position.set(2.12, 1.85, -0.5);

  const sonarRings = [];
  for (let i = 0; i < 3; i++) {
    const ringGeo = new THREE.RingGeometry(1.5, 1.64, 64);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#2dc6db',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = -1.2;
    vesselGroup.add(ring);
    sonarRings.push({ mesh: ring, mat: ringMat, offset: i / 3 });
  }

  vesselGroup.add(leftHull, rightHull, leftBow, rightBow, mainDeck, upperDeck, cabin, navStripL, navStripR);
  vesselGroup.position.set(-2, 7.3, -8);
  vesselGroup.rotation.y = Math.PI * 0.32;
  scene.add(vesselGroup);

  // =========================================================================
  // 5. DYNAMIC DAWN OCEAN SURFACE, GOD-RAYS & BIOLUMINESCENT PLANKTON
  // =========================================================================
  const surfaceGeo = new THREE.PlaneGeometry(180, 180, 84, 84);
  surfaceGeo.rotateX(Math.PI * 0.5);

  const surfaceMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uDawnColor: { value: new THREE.Color('#f3a35c') },
      uDawnSoft: { value: new THREE.Color('#ffe0ad') },
      uTealColor: { value: new THREE.Color('#1b7a8c') },
      uDeepColor: { value: new THREE.Color('#041620') },
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: 0.018 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying float vDist;

      void main() {
        vec3 pos = position;
        float w1 = sin(pos.x * 0.18 + uTime * 0.85) * cos(pos.z * 0.14 + uTime * 0.65) * 0.55;
        float w2 = sin(pos.x * 0.42 - uTime * 1.15 + pos.z * 0.32) * 0.22;
        float w3 = cos(pos.z * 0.72 + uTime * 1.45 - pos.x * 0.28) * 0.10;
        pos.y += w1 + w2 + w3;

        float dx = 0.18 * cos(pos.x * 0.18 + uTime * 0.85) * cos(pos.z * 0.14 + uTime * 0.65) * 0.55
                 + 0.42 * cos(pos.x * 0.42 - uTime * 1.15 + pos.z * 0.32) * 0.22;
        float dz = -0.14 * sin(pos.x * 0.18 + uTime * 0.85) * sin(pos.z * 0.14 + uTime * 0.65) * 0.55
                 - 0.72 * sin(pos.z * 0.72 + uTime * 1.45 - pos.x * 0.28) * 0.10;

        vWaveNormal = normalize(vec3(-dx, -1.0, -dz));
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDawnColor;
      uniform vec3 uDawnSoft;
      uniform vec3 uTealColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying float vDist;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWaveNormal);
        float lookUp = max(dot(N, V), 0.0);
        float snell = smoothstep(0.12, 0.78, lookUp);

        float ripple = sin(vWorldPos.x * 0.6 + uTime * 1.3) * sin(vWorldPos.z * 0.55 - uTime * 1.1);
        float sunCore = smoothstep(0.55, 0.96, lookUp + ripple * 0.08);

        vec3 waterCol = mix(uDeepColor, uTealColor, snell * 0.85);
        waterCol = mix(waterCol, uDawnColor, sunCore * 0.72);
        waterCol = mix(waterCol, uDawnSoft, pow(sunCore, 3.0) * 0.55);

        float fogFactor = 1.0 - exp(-pow(max(vDist, 0.0) * uFogDensity, 2.0));
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(waterCol, 0.94);
      }
    `,
  });
  const oceanSurface = new THREE.Mesh(surfaceGeo, surfaceMat);
  oceanSurface.position.y = 7.6;
  scene.add(oceanSurface);

  // Volumetric God-Rays
  const rayGroup = new THREE.Group();
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uRayColor: { value: new THREE.Color('#f3a35c') },
      uTealRay: { value: new THREE.Color('#2dc6db') },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uRayColor;
      uniform vec3 uTealRay;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float horiz = pow(sin(vUv.x * 3.14159), 2.2);
        float vert = smoothstep(0.0, 0.88, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        float shimmer = 0.72 + 0.28 * sin(vUv.x * 10.0 + uTime * 0.65);
        vec3 col = mix(uTealRay, uRayColor, smoothstep(0.35, 1.0, vUv.y));
        float alpha = horiz * vert * shimmer * 0.085 * uIntensity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  [
    { x: -10, z: -8, w: 6.5, h: 24, ry: 0.2, rz: -0.22 },
    { x: -3, z: -12, w: 8.5, h: 26, ry: -0.15, rz: -0.18 },
    { x: 5, z: -6, w: 7.0, h: 22, ry: 0.4, rz: -0.24 },
    { x: 12, z: -14, w: 9.0, h: 26, ry: -0.35, rz: -0.2 },
    { x: -7, z: -18, w: 10.0, h: 28, ry: 0.6, rz: -0.16 },
    { x: 3, z: -22, w: 11.0, h: 28, ry: -0.5, rz: -0.21 },
    // Six big overlapping transparent quads is a lot of blended fill; half of
    // them carry the effect perfectly well on a phone.
  ].filter((_, i) => !lowPower || i % 2 === 0).forEach((cfg) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(cfg.w, cfg.h), rayMat);
    mesh.position.set(cfg.x, -3.5, cfg.z);
    mesh.rotation.y = cfg.ry;
    mesh.rotation.z = cfg.rz;
    rayGroup.add(mesh);
  });
  scene.add(rayGroup);

  // Marine Snow & Bioluminescent Plankton
  const particleCount = lowPower ? 480 : 1350;
  const pPos = new Float32Array(particleCount * 3);
  const pScale = new Float32Array(particleCount);
  const pSeed = new Float32Array(particleCount);
  const pWarm = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 68;
    pPos[i * 3 + 1] = (Math.random() - 0.5) * 48 - 10;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 65 - 8;
    pScale[i] = 0.6 + Math.random() * 2.4;
    pSeed[i] = Math.random() * Math.PI * 2;
    pWarm[i] = Math.random() > 0.72 ? 1.0 : 0.0;
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  particleGeo.setAttribute('aScale', new THREE.BufferAttribute(pScale, 1));
  particleGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1));
  particleGeo.setAttribute('aWarm', new THREE.BufferAttribute(pWarm, 1));

  const particleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, maxPixelRatio) },
      uBiolum: { value: 0.35 },
      uPulseBoost: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aScale;
      attribute float aSeed;
      attribute float aWarm;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uPulseBoost;

      varying float vWarm;
      varying float vAlpha;

      void main() {
        vec3 pos = position;
        pos.y += sin(uTime * 0.25 + aSeed) * 0.8 + mod(uTime * 0.18 + aSeed * 3.0, 6.0) * 0.15;
        pos.x += cos(uTime * 0.18 + aSeed * 1.7) * 0.55;

        vec4 mvPos = viewMatrix * modelMatrix * vec4(pos, 1.0);
        float dist = max(-mvPos.z, 1.0);
        gl_PointSize = aScale * (18.0 + uPulseBoost * 10.0) * uPixelRatio / dist;
        vWarm = aWarm;
        vAlpha = smoothstep(52.0, 6.0, dist) * (0.45 + 0.55 * sin(uTime * 1.4 + aSeed * 5.0)) + uPulseBoost * 0.35;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBiolum;
      varying float vWarm;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = pow(1.0 - d * 2.0, 2.2);
        vec3 cool = vec3(0.32, 0.82, 0.92);
        vec3 warm = vec3(0.98, 0.72, 0.42);
        vec3 col = mix(cool, warm, vWarm * uBiolum);
        gl_FragColor = vec4(col, glow * min(1.0, vAlpha) * 0.68);
      }
    `,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  scene.add(particles);

  // =========================================================================
  // 6. INTERACTIVE 3D BUBBLE BURSTS & SONAR RIPPLES
  // =========================================================================
  const activeBursts = [];
  const activeRipples = [];
  const bubbleMat = new THREE.MeshBasicMaterial({
    color: '#a8f2ff',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const bubbleGeo = new THREE.SphereGeometry(0.11, 8, 8);

  let attractPoint = null;
  let attractTimer = 0;
  let sonarBoost = 0;

  function spawnBubbleBurst(worldPos, count = 22) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(bubbleGeo, bubbleMat);
      m.position.copy(worldPos).add(
        new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2.2)
      );
      const s = 0.5 + Math.random() * 1.4;
      m.scale.setScalar(s);
      scene.add(m);
      activeBursts.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 2.4 + Math.random() * 2.8, (Math.random() - 0.5) * 1.4),
        life: 0,
        maxLife: 1.6 + Math.random() * 1.1,
      });
    }
  }

  function spawnSonarRipple(worldPos, colorHex = '#3ad0e6', maxScale = 9) {
    const geo = new THREE.RingGeometry(0.45, 0.56, 48);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(worldPos);
    mesh.lookAt(camera.position);
    scene.add(mesh);
    activeRipples.push({ mesh, mat, geo, life: 0, maxLife: 1.45, maxScale });
  }

  // =========================================================================
  // 7. SYNTHESIZED WEB AUDIO OCEAN AMBIENCE + WHALE CALL (Optional Toggle)
  // =========================================================================
  let audioCtx = null;
  let audioEnabled = false;
  let oceanGain = null;
  let whaleTimer = null;

  function playWhaleCall() {
    if (!audioCtx || !audioEnabled) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const filter = audioCtx.createBiquadFilter();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    const baseFreq = 110 + Math.random() * 45;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.48, now + 0.9);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 2.6);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);

    osc.connect(filter).connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 2.9);
  }

  function playSonarPing() {
    if (!audioCtx || !audioEnabled) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.55);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.7);
  }

  function toggleOceanAudio(btn) {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      // Filtered pink-like ocean swell noise
      const bufferSize = audioCtx.sampleRate * 3;
      const noiseBuf = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.96300 * b1 + w * 0.2965164;
        b2 = 0.57000 * b2 + w * 1.0526913;
        data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.06;
      }
      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuf;
      noise.loop = true;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;

      oceanGain = audioCtx.createGain();
      oceanGain.gain.value = 0;
      noise.connect(filter).connect(oceanGain).connect(audioCtx.destination);
      noise.start();
    }

    if (audioCtx.state === 'suspended') audioCtx.resume();
    audioEnabled = !audioEnabled;
    oceanGain.gain.setTargetAtTime(audioEnabled ? 0.45 : 0.0, audioCtx.currentTime, 0.25);

    if (audioEnabled) {
      playWhaleCall();
      whaleTimer = setInterval(() => {
        if (audioEnabled) playWhaleCall();
      }, 9500);
    } else if (whaleTimer) {
      clearInterval(whaleTimer);
      whaleTimer = null;
    }

    if (btn) {
      btn.classList.toggle('active', audioEnabled);
      btn.textContent = audioEnabled ? '🔊 Sound' : '🔇 Sound';
    }
  }

  // =========================================================================
  // 8. INTERACTIVE UI INJECTION (Explorer Pills, Cursor Tag & Species Card)
  // =========================================================================
  let focusMode = 'dive'; // 'dive' | 'whale' | 'dolphin' | 'manta' | 'shark' | 'humpback' | 'sperm' | 'orca'

  const explorerBar = document.createElement('div');
  explorerBar.className = 'ocean-explorer';
  explorerBar.setAttribute('role', 'region');
  explorerBar.setAttribute('aria-label', 'Interactive 3D ocean camera and sonar controls');
  explorerBar.innerHTML = `
    <button type="button" class="ocean-pill active" data-focus="dive" title="Scroll-driven dive camera">Dive</button>
    <button type="button" class="ocean-pill" data-focus="whale" title="Follow the 3D Blue Whale">Whale</button>
    <button type="button" class="ocean-pill" data-focus="dolphin" title="Follow Spinner Dolphins">Dolphins</button>
    <button type="button" class="ocean-pill" data-focus="manta" title="Follow Manta Rays">Manta</button>
    <span class="ocean-divider" aria-hidden="true"></span>
    <button type="button" class="ocean-pill ocean-pill--accent" id="oceanSonarBtn" title="Send underwater sonar pulse">Sonar</button>
    <button type="button" class="ocean-pill" id="oceanAudioBtn" title="Toggle synthesized ocean sound">🔇 Sound</button>
  `;
  document.body.appendChild(explorerBar);

  const cursorTag = document.createElement('div');
  cursorTag.className = 'ocean-cursor-tag';
  document.body.appendChild(cursorTag);

  const spotlightCard = document.createElement('aside');
  spotlightCard.className = 'species-spotlight';
  spotlightCard.setAttribute('aria-live', 'polite');
  spotlightCard.innerHTML = `
    <div class="species-spotlight__head">
      <div>
        <div class="species-spotlight__eyebrow" id="spEyebrow"></div>
        <h3 class="species-spotlight__title" id="spTitle"></h3>
        <div class="species-spotlight__sci" id="spSci"></div>
      </div>
      <button type="button" class="species-spotlight__close" id="spClose" aria-label="Close spotlight">×</button>
    </div>
    <div class="species-spotlight__stats">
      <div class="species-spotlight__stat"><span>Length</span><strong id="spSize"></strong></div>
      <div class="species-spotlight__stat"><span>Season</span><strong id="spSeason"></strong></div>
      <div class="species-spotlight__stat"><span>Depth</span><strong id="spDepth"></strong></div>
    </div>
    <p class="species-spotlight__desc" id="spDesc"></p>
    <div class="species-spotlight__actions">
      <button type="button" class="species-spotlight__btn" id="spFollowBtn">Follow in 3D</button>
      <a href="/book-now" class="species-spotlight__btn species-spotlight__btn--primary">Book Sighting →</a>
    </div>
  `;
  document.body.appendChild(spotlightCard);

  const focusBtns = explorerBar.querySelectorAll('[data-focus]');
  const sonarBtn = document.getElementById('oceanSonarBtn');
  const audioBtn = document.getElementById('oceanAudioBtn');
  const spFollowBtn = document.getElementById('spFollowBtn');
  const spCloseBtn = document.getElementById('spClose');

  let activeSpotlightKey = null;

  function setFocusMode(mode) {
    focusMode = mode;
    focusBtns.forEach((b) => b.classList.toggle('active', b.dataset.focus === mode));
    if (mode !== 'dive' && isPlayingFilm) setFilmPlaying(false);
  }

  focusBtns.forEach((btn) => {
    btn.addEventListener('click', () => setFocusMode(btn.dataset.focus));
  });

  function openSpeciesSpotlight(speciesKey) {
    const info = SPECIES_INFO[speciesKey];
    if (!info) return;
    activeSpotlightKey = speciesKey;
    document.getElementById('spEyebrow').textContent = info.eyebrow;
    document.getElementById('spTitle').textContent = info.name;
    document.getElementById('spSci').textContent = info.sci;
    document.getElementById('spSize').textContent = info.size;
    document.getElementById('spSeason').textContent = info.season;
    document.getElementById('spDepth').textContent = info.depth;
    document.getElementById('spDesc').textContent = info.desc;
    spFollowBtn.style.display = info.focusKey ? 'inline-block' : 'none';
    spotlightCard.classList.add('open');
  }

  spCloseBtn.addEventListener('click', () => spotlightCard.classList.remove('open'));
  spFollowBtn.addEventListener('click', () => {
    const info = SPECIES_INFO[activeSpotlightKey];
    if (info && info.focusKey) {
      setFocusMode(info.focusKey);
    }
  });

  function triggerGlobalSonar() {
    sonarBoost = 1.0;
    const ahead = new THREE.Vector3(0, 0, -14).applyQuaternion(camera.quaternion).add(camera.position);
    spawnSonarRipple(ahead, '#3ad0e6', 14);
    spawnSonarRipple(leadWhale.wrapper.position, '#f3a35c', 11);
    playSonarPing();
  }
  sonarBtn.addEventListener('click', triggerGlobalSonar);
  audioBtn.addEventListener('click', () => toggleOceanAudio(audioBtn));

  // Raycaster for Interactive Hover & Click on 3D Marine Animals or Water
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const interactiveIgnoreSelector =
    'a, button, input, select, textarea, label, iframe, .cinema-dock, .ocean-explorer, .species-spotlight, .header, .social-dock, .depth-rail, .mobile-cta-bar, .lightbox, .modal, .crew-card, .readout, .activity-card, .charter-card, .blog-post, .research-card, .booking-form, .contact-form, .gallery-item, .cta-band, .callout, .card';

  let hoveredController = null;

  window.addEventListener(
    'pointermove',
    (e) => {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 2;

      if (e.target && e.target.closest && e.target.closest(interactiveIgnoreSelector)) {
        hoveredController = null;
        cursorTag.classList.remove('visible');
        document.body.style.cursor = '';
        return;
      }

      pointerNDC.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(hitProxies, false);
      if (hits.length > 0) {
        const ctrl = hits[0].object.userData.controller;
        hoveredController = ctrl;
        const info = SPECIES_INFO[ctrl.speciesKey];
        cursorTag.textContent = `${info.name} · Click to interact`;
        cursorTag.style.transform = `translate(${e.clientX + 16}px, ${e.clientY - 14}px)`;
        cursorTag.classList.add('visible');
        document.body.style.cursor = 'pointer';
      } else {
        hoveredController = null;
        cursorTag.classList.remove('visible');
        document.body.style.cursor = '';
      }
    },
    { passive: true }
  );

  window.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest(interactiveIgnoreSelector)) return;

    pointerNDC.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(hitProxies, false);

    if (hits.length > 0) {
      const ctrl = hits[0].object.userData.controller;
      ctrl.exciteTimer = 2.6;
      spawnBubbleBurst(ctrl.wrapper.position, 28);
      spawnSonarRipple(ctrl.wrapper.position, '#f3a35c', 9);
      if (ctrl.speciesKey === 'whale') playWhaleCall();
      else playSonarPing();
      openSpeciesSpotlight(ctrl.speciesKey);
    } else {
      // Clicked open water -> spawn ripple & bubbles at ~16 units in front of camera
      const targetPt = new THREE.Vector3();
      raycaster.ray.at(16, targetPt);
      spawnBubbleBurst(targetPt, 16);
      spawnSonarRipple(targetPt, '#3ad0e6', 7.5);
      attractPoint = targetPt.clone();
      attractTimer = 3.2;
      playSonarPing();
    }
  });

  // =========================================================================
  // 9. SCROLL CHOREOGRAPHY, CAMERA KEYFRAMES & "WATCH AS FILM" DIRECTOR
  // =========================================================================
  let targetScroll = 0;
  let smoothScroll = 0;
  let mouseX = 0;
  let mouseY = 0;
  let smoothMouseX = 0;
  let smoothMouseY = 0;

  function computeScrollProgress() {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    return Math.min(1, Math.max(0, window.scrollY / maxScroll));
  }

  window.addEventListener('scroll', () => {
    targetScroll = computeScrollProgress();
  }, { passive: true });
  targetScroll = computeScrollProgress();
  smoothScroll = targetScroll;

  /* The keyframes store `depth` and `ray`, but callers read `depthMeters` and
     `rayIntensity`, which only the interpolated result below defines. Handing
     back a raw frame at either end of the scroll therefore produced
     "DEPTH undefinedm" in the HUD at the very top and bottom of every page. */
  function frameAsResult(f) {
    return {
      cam: f.cam,
      look: f.look,
      fog: f.fog,
      fogDensity: f.fogDensity,
      depthMeters: f.depth,
      rayIntensity: f.ray,
      biolum: f.biolum,
    };
  }

  function lerpKeyframes(frames, t) {
    if (t <= frames[0].t) return frameAsResult(frames[0]);
    if (t >= frames[frames.length - 1].t) return frameAsResult(frames[frames.length - 1]);
    for (let i = 0; i < frames.length - 1; i++) {
      const a = frames[i];
      const b = frames[i + 1];
      if (t >= a.t && t <= b.t) {
        const local = (t - a.t) / (b.t - a.t);
        const s = local * local * (3 - 2 * local);
        return {
          cam: a.cam.clone().lerp(b.cam, s),
          look: a.look.clone().lerp(b.look, s),
          fog: a.fog.clone().lerp(b.fog, s),
          fogDensity: a.fogDensity + (b.fogDensity - a.fogDensity) * s,
          depthMeters: Math.round(a.depth + (b.depth - a.depth) * s),
          rayIntensity: a.ray + (b.ray - a.ray) * s,
          biolum: a.biolum + (b.biolum - a.biolum) * s,
        };
      }
    }
    return frameAsResult(frames[0]);
  }

  const cameraKeyframes = [
    { t: 0.0, cam: new THREE.Vector3(-2.5, 1.4, 15.5), look: new THREE.Vector3(2.8, 3.2, -4.0), fog: new THREE.Color('#072938'), fogDensity: 0.019, depth: 4, ray: 1.15, biolum: 0.25 },
    { t: 0.22, cam: new THREE.Vector3(3.2, -3.5, 14.0), look: new THREE.Vector3(-1.5, -1.2, -5.0), fog: new THREE.Color('#051f2c'), fogDensity: 0.022, depth: 22, ray: 0.82, biolum: 0.4 },
    { t: 0.46, cam: new THREE.Vector3(4.5, -6.2, 8.5), look: new THREE.Vector3(-1.8, 4.2, -7.5), fog: new THREE.Color('#041722'), fogDensity: 0.024, depth: 44, ray: 0.55, biolum: 0.55 },
    { t: 0.70, cam: new THREE.Vector3(-4.8, -14.0, 12.5), look: new THREE.Vector3(1.2, -13.5, -6.0), fog: new THREE.Color('#030f17'), fogDensity: 0.027, depth: 76, ray: 0.25, biolum: 0.85 },
    { t: 0.90, cam: new THREE.Vector3(1.5, -19.5, 11.5), look: new THREE.Vector3(-0.5, -17.0, -7.0), fog: new THREE.Color('#030d13'), fogDensity: 0.026, depth: 102, ray: 0.14, biolum: 1.0 },
    { t: 1.0, cam: new THREE.Vector3(0.0, -21.0, 10.0), look: new THREE.Vector3(0.5, -15.5, -8.0), fog: new THREE.Color('#051822'), fogDensity: 0.023, depth: 112, ray: 0.35, biolum: 1.0 },
  ];

  // Cinema Film Player
  const filmToggleBtns = document.querySelectorAll('[data-film-toggle]');
  const cinemaDock = document.getElementById('cinemaDock');
  const cinemaPlayBtn = document.getElementById('cinemaPlayBtn');
  const cinemaProgressFill = document.getElementById('cinemaProgressFill');
  const cinemaDepthLabel = document.getElementById('cinemaDepthLabel');
  const cinemaTimeLabel = document.getElementById('cinemaTimeLabel');
  const railDepthReadout = document.getElementById('railDepthReadout');
  const speedBtn = document.getElementById('cinemaSpeedBtn');

  let isPlayingFilm = false;
  let filmSpeed = 1;

  function setFilmPlaying(active) {
    isPlayingFilm = active;
    if (active && focusMode !== 'dive') setFocusMode('dive');
    document.body.classList.toggle('cinema-playing', active);
    if (cinemaDock) cinemaDock.classList.toggle('playing', active);
    filmToggleBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const label = btn.querySelector('[data-film-label]');
      if (label) {
        label.textContent = active
          ? (btn.dataset.pauseLabel || 'Pause Film')
          : (btn.dataset.playLabel || 'Watch as Film');
      }
    });
    if (cinemaPlayBtn) {
      cinemaPlayBtn.innerHTML = active
        ? '<span class="cinema-icon">❚❚</span><span>Pause Film</span>'
        : '<span class="cinema-icon">▶</span><span>Play Film</span>';
    }
  }

  function toggleFilm() {
    if (prefersReducedMotion) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (!isPlayingFilm && window.scrollY >= maxScroll - 8) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      smoothScroll = 0;
      targetScroll = 0;
    }
    setFilmPlaying(!isPlayingFilm);
  }

  filmToggleBtns.forEach((btn) => btn.addEventListener('click', toggleFilm));
  if (cinemaPlayBtn) cinemaPlayBtn.addEventListener('click', toggleFilm);
  if (speedBtn) {
    speedBtn.addEventListener('click', () => {
      filmSpeed = filmSpeed === 1 ? 1.5 : filmSpeed === 1.5 ? 2 : 1;
      speedBtn.textContent = filmSpeed + '×';
    });
  }

  const cancelFilmOnUserInput = () => {
    if (isPlayingFilm) setFilmPlaying(false);
  };
  window.addEventListener('wheel', cancelFilmOnUserInput, { passive: true });
  window.addEventListener('touchmove', cancelFilmOnUserInput, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Space', 'Home', 'End'].includes(e.code)) {
      cancelFilmOnUserInput();
    }
  });

  // Subtle 3D Card Tilt on Pointer Move
  if (!prefersReducedMotion && window.matchMedia('(pointer: fine)').matches) {
    const tiltSelectors = '.tilt-3d, .activity-card, .charter-card, .blog-post, .research-card, .mission-card, .fleet-card, .stat-card, .pricing-card, .species-card';
    document.querySelectorAll(tiltSelectors).forEach((card) => {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = '1';
      card.style.transformStyle = 'preserve-3d';
      card.addEventListener('mousemove', (e) => {
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `perspective(900px) rotateX(${(-py * 4.5).toFixed(2)}deg) rotateY(${(px * 5.5).toFixed(2)}deg) translateY(-3px)`;
      });
      card.addEventListener('mouseleave', () => {
        card.style.transform = '';
      });
    });
  }

  // =========================================================================
  // 10. ANIMATION LOOP
  // =========================================================================
  const clock = new THREE.Clock();
  let lastFrameTime = 0;
  const smoothCamPos = camera.position.clone();
  const smoothLookAt = new THREE.Vector3(2.8, 3.2, -4.0);

  function formatTimecode(progress) {
    const totalMinutes = Math.round(6 * 60 + progress * (5 * 60));
    const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    return `${hh}:${mm} HRS`;
  }

  let lastDraw = 0;
  function animate(now) {
    requestAnimationFrame(animate);
    /* 120 Hz phones: draw every other refresh. Rendering at 120 doubles the GPU load and the phone
       heats up and throttles within a minute; 90 Hz screens (11.1 ms) still draw every frame. */
    now = now || performance.now();
    if (lowPower && now - lastDraw < 10) return;
    lastDraw = now;

    /* A hidden tab still runs this loop in some browsers, and on a laptop
       that is a WebGL scene quietly draining the battery behind someone's
       work. Skip the whole frame, and swallow the elapsed time so the animals
       do not teleport across the ocean when the tab comes back. */
    if (document.hidden) {
      lastFrameTime = prefersReducedMotion ? 0.5 : clock.getElapsedTime();
      return;
    }

    const elapsed = prefersReducedMotion ? 0.5 : clock.getElapsedTime();
    const dt = Math.min(0.05, Math.max(0.001, elapsed - lastFrameTime));
    lastFrameTime = elapsed;

    // Auto-scroll when Cinema Mode is playing
    if (isPlayingFilm) {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const durationSec = Math.max(14, Math.min(38, maxScroll / 90));
      const step = (maxScroll / durationSec) * filmSpeed * dt;
      const nextY = window.scrollY + step;
      if (nextY >= maxScroll) {
        window.scrollTo(0, maxScroll);
        setFilmPlaying(false);
      } else {
        window.scrollTo(0, nextY);
      }
      targetScroll = computeScrollProgress();
    }

    smoothScroll += (targetScroll - smoothScroll) * 0.065;
    smoothMouseX += (mouseX - smoothMouseX) * 0.05;
    smoothMouseY += (mouseY - smoothMouseY) * 0.05;

    const kf = lerpKeyframes(cameraKeyframes, smoothScroll);

    // Advance every skeletal animation at real time. Tail-beat rate is set
    // per animal by updateSwimmer from how fast it is actually swimming, so
    // speeding the mixer up here as well would double-count the excitement.
    for (let i = 0; i < mixers.length; i++) {
      const { mixer, controller } = mixers[i];
      if (controller.exciteTimer > 0) {
        controller.exciteTimer = Math.max(0, controller.exciteTimer - dt);
      }
      mixer.update(dt);
    }

    // ── The living cast ────────────────────────────────────────────────
    // Each animal steers itself (see updateSwimmer); nothing here dictates a
    // path. Clicking an animal excites it, which updateSwimmer turns into a
    // real burst of speed rather than a cosmetic barrel roll.
    updateWhaleBreathing(dt);
    updateSwimmer(leadWhale, dt);
    updateCalf(dt);
    updateDolphins(dt);
    mantas.forEach((m) => updateSwimmer(m, dt));
    updateSwimmer(reefShark, dt);
    updateHumpback(dt);
    updateSpermWhales(dt);
    updateOrcas(dt);
    keepApart(dt);
    updateBaitBall(elapsed);

    // A click on open water scatters the bait ball away from the point
    if (attractTimer > 0) {
      attractTimer = Math.max(0, attractTimer - dt);
      if (attractPoint) baitCentre.lerp(attractPoint, Math.min(0.4, attractTimer * 0.1));
    }

    // Camera Mode Resolution (Scroll Dive vs Interactive Animal Follow-Cam)
    const desiredCam = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    /* Follow-cam distances are set off each animal's real length, because the
       cast is no longer all roughly one size: a 16-unit whale framed from the
       8 units that suited the old models fills the whole viewport with flank.
       Roughly two body lengths back reads as a wildlife shot. */
    if (focusMode === 'whale') {
      desiredCam.copy(leadWhale.wrapper.position).add(new THREE.Vector3(-20 + smoothMouseX * 7.0, 6.0 - smoothMouseY * 4.0, 32));
      desiredLook.copy(leadWhale.wrapper.position);
    } else if (focusMode === 'dolphin') {
      // Frame the whole pod, not one animal
      desiredCam.copy(_podCentre).add(new THREE.Vector3(5.5 + smoothMouseX * 3.0, 1.6 - smoothMouseY * 2.0, 11.0));
      desiredLook.copy(_podCentre);
    } else if (focusMode === 'manta') {
      const leadManta = mantas[0].wrapper.position;
      desiredCam.copy(leadManta).add(new THREE.Vector3(-7.0 + smoothMouseX * 3.5, 3.0 - smoothMouseY * 2.0, 12.5));
      desiredLook.copy(leadManta);
    } else if (focusMode === 'shark') {
      const s = reefShark.wrapper.position;
      desiredCam.copy(s).add(new THREE.Vector3(-5.0 + smoothMouseX * 3.0, 2.0 - smoothMouseY * 1.8, 9.0));
      desiredLook.copy(s);
    } else if (focusMode === 'humpback') {
      const h = humpback.wrapper.position;
      desiredCam.copy(h).add(new THREE.Vector3(-13.0 + smoothMouseX * 5.0, 3.0 - smoothMouseY * 3.0, 19.0));
      desiredLook.copy(h);
    } else if (focusMode === 'sperm') {
      const sp = spermWhales[0].wrapper.position;
      desiredCam.copy(sp).add(new THREE.Vector3(-10.0 + smoothMouseX * 4.0, 2.5 - smoothMouseY * 2.5, 15.0));
      desiredLook.copy(sp);
    } else if (focusMode === 'orca') {
      desiredCam.copy(_orcaCentre).add(new THREE.Vector3(4.0 + smoothMouseX * 3.5, 1.5 - smoothMouseY * 2.0, 13.0));
      desiredLook.copy(_orcaCentre);
    } else {
      const swayX = Math.sin(elapsed * 0.35) * 0.25;
      const swayY = Math.cos(elapsed * 0.28) * 0.18;
      desiredCam.set(
        kf.cam.x + swayX + smoothMouseX * 0.95,
        kf.cam.y + swayY - smoothMouseY * 0.58,
        kf.cam.z
      );
      desiredLook.set(
        kf.look.x + smoothMouseX * 0.5,
        kf.look.y - smoothMouseY * 0.35,
        kf.look.z
      );
    }

    smoothCamPos.lerp(desiredCam, 0.065);
    smoothLookAt.lerp(desiredLook, 0.08);
    camera.position.copy(smoothCamPos);
    camera.lookAt(smoothLookAt);
    camFillLight.position.copy(camera.position);

    // Sync scene atmosphere & fog
    fog.color.copy(kf.fog);
    fog.density = focusMode === 'dive' ? kf.fogDensity : 0.017;
    scene.background.copy(kf.fog);

    sonarBoost = Math.max(0, sonarBoost - dt * 0.75);
    surfaceMat.uniforms.uTime.value = elapsed;
    surfaceMat.uniforms.uFogColor.value.copy(kf.fog);
    rayMat.uniforms.uTime.value = elapsed;
    rayMat.uniforms.uIntensity.value = focusMode === 'dive' ? kf.rayIntensity : 0.9;
    particleMat.uniforms.uTime.value = elapsed;
    particleMat.uniforms.uBiolum.value = kf.biolum;
    particleMat.uniforms.uPulseBoost.value = sonarBoost;

    // Update Vessel Bobbing & Sonar
    vesselGroup.position.y = 7.35 + Math.sin(elapsed * 0.9) * 0.22;
    vesselGroup.rotation.z = Math.sin(elapsed * 0.7) * 0.035;
    vesselGroup.rotation.x = Math.cos(elapsed * 0.8) * 0.02;
    sonarRings.forEach(({ mesh, mat, offset }) => {
      const cycle = (elapsed * 0.42 + offset) % 1.0;
      const scale = 1.0 + cycle * 6.5;
      mesh.scale.set(scale, 1, scale);
      mat.opacity = (1.0 - cycle) * 0.32;
    });

    // Update Interactive Bubble Bursts
    for (let i = activeBursts.length - 1; i >= 0; i--) {
      const b = activeBursts[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        scene.remove(b.mesh);
        activeBursts.splice(i, 1);
      } else {
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.position.x += Math.sin(elapsed * 6 + i) * 0.015;
        const fade = 1.0 - b.life / b.maxLife;
        b.mesh.scale.setScalar(0.8 * fade + 0.2);
      }
    }

    // Update Interactive Sonar Ripples
    for (let i = activeRipples.length - 1; i >= 0; i--) {
      const r = activeRipples[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        scene.remove(r.mesh);
        r.geo.dispose();
        r.mat.dispose();
        activeRipples.splice(i, 1);
      } else {
        const p = r.life / r.maxLife;
        r.mesh.scale.setScalar(1.0 + p * r.maxScale);
        if (!r.flat) r.mesh.lookAt(camera.position);
        r.mat.opacity = (1.0 - p) * 0.85;
      }
    }

    // Update HUD Readouts
    const depthStr = String(kf.depthMeters).padStart(3, '0') + 'm';
    if (cinemaDepthLabel) cinemaDepthLabel.textContent = `DEPTH ${depthStr}`;
    if (cinemaTimeLabel) cinemaTimeLabel.textContent = formatTimecode(smoothScroll);
    if (cinemaProgressFill) cinemaProgressFill.style.width = `${(smoothScroll * 100).toFixed(1)}%`;
    if (railDepthReadout) railDepthReadout.textContent = depthStr;

    renderer.render(scene, camera);
  }

  animate();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight);
    particleMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
  });
})();
