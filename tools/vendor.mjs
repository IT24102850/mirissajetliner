// Self-host the runtime libraries in public/vendor/ (no CDN at runtime).
//   node tools/vendor.mjs            → npm-packs the pinned versions and copies what the site uses
//
// three.js addons are copied with their relative-import closure, so adding an
// entry to ADDONS is all it takes. Paths carry the version, which lets
// vercel.json serve /vendor/** as immutable.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, posix, resolve } from 'node:path';

const THREE = '0.160.0', GSAP = '3.12.5', LENIS = '1.1.13';
const ADDONS = [
  'loaders/GLTFLoader.js',
  'libs/meshopt_decoder.module.js',
  'utils/SkeletonUtils.js',
  'utils/BufferGeometryUtils.js',
  'objects/Sky.js',
  'objects/Water.js',
  'postprocessing/EffectComposer.js',
  'postprocessing/Pass.js',
  'postprocessing/UnrealBloomPass.js',
  'postprocessing/ShaderPass.js',
  'postprocessing/OutputPass.js',
  'postprocessing/BokehPass.js',
  'renderers/CSS3DRenderer.js',
  'controls/OrbitControls.js',
];

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');
const tmp = mkdtempSync(join(tmpdir(), 'mj-vendor-'));
const pkg = (spec) => {
  const tgz = execSync(`npm pack ${spec} --silent`, { cwd: tmp }).toString().trim().split('\n').pop();
  const name = tgz.replace(/\.tgz$/, ''), dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  execSync(`tar -xzf "${tgz}" -C "${name}"`, { cwd: tmp });   // relative: GNU tar reads "C:" as a host
  return join(dir, 'package');
};

rmSync(out, { recursive: true, force: true });

// three: minified core + addon closure
const three = pkg(`three@${THREE}`);
const tOut = join(out, `three@${THREE}`);
mkdirSync(join(tOut, 'build'), { recursive: true });
cpSync(join(three, 'build/three.module.min.js'), join(tOut, 'build/three.module.min.js'));
cpSync(join(three, 'LICENSE'), join(tOut, 'LICENSE'));
const seen = new Set();
const walk = (rel) => {
  if (seen.has(rel)) return;
  seen.add(rel);
  const src = join(three, 'examples/jsm', rel);
  const code = readFileSync(src, 'utf8');
  const dst = join(tOut, 'addons', rel);
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, code);
  for (const m of code.matchAll(/(?:import|export)[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    walk(posix.normalize(posix.join(posix.dirname(rel), m[1])));
  }
};
ADDONS.forEach(walk);

// gsap + ScrollTrigger (UMD, exposes window.gsap / window.ScrollTrigger)
const gsap = pkg(`gsap@${GSAP}`);
const gOut = join(out, `gsap@${GSAP}`);
mkdirSync(gOut, { recursive: true });
for (const f of ['gsap.min.js', 'ScrollTrigger.min.js']) cpSync(join(gsap, 'dist', f), join(gOut, f));

// lenis (UMD, exposes window.Lenis)
const lenis = pkg(`lenis@${LENIS}`);
const lOut = join(out, `lenis@${LENIS}`);
mkdirSync(lOut, { recursive: true });
cpSync(join(lenis, 'dist/lenis.min.js'), join(lOut, 'lenis.min.js'));
if (existsSync(join(lenis, 'LICENSE'))) cpSync(join(lenis, 'LICENSE'), join(lOut, 'LICENSE'));

rmSync(tmp, { recursive: true, force: true });
console.log(`vendor: three ${THREE} (+${seen.size} addon files), gsap ${GSAP}, lenis ${LENIS} → public/vendor/`);
