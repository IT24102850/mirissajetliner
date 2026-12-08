// Copy the shared partials (public/partials/*.html) into every page, between markers:
//   <!-- @nav bookbar=off skip=crossing -->  …generated…  <!-- /@nav -->
// No build step at runtime: the output is committed, so every page stays fully static and crawlable.
//
// In a partial:
//   {{key}} / {{key|default}}         ← marker arguments (key=value or key="value with spaces")
//   {{data}}                          ← every data-* argument, as attributes (3D placement of the footer, …)
//   <!--?key=value--> … <!--/?-->     ← kept only if the argument matches (also key!=value)
//   data-nav="page"                   ← the link for the current page gets aria-current="page"
//
//   npm run partials            write
//   npm run partials -- --check exit 1 if any page is out of date (CI)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const partialsDir = join(root, 'partials');
const check = process.argv.includes('--check');

const partials = Object.fromEntries(readdirSync(partialsDir).filter((f) => f.endsWith('.html')).map((f) => [basename(f, '.html'), readFileSync(join(partialsDir, f), 'utf8').replace(/\r\n/g, '\n')]));

function pages(dir) {
  const out = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f === 'blog') out.push(...pages(p)); continue; }
    if (f.endsWith('.html')) out.push(p);
  }
  return out;
}
const pageName = (file) => {
  const rel = relative(root, file).split('\\').join('/').replace(/\.html$/, '');
  return rel === 'index' ? 'home' : rel.startsWith('blog/') ? 'blog' : rel;
};

const COND = /<!--\?(\w+)(!?=)([^-]*?)-->\n?([\s\S]*?)<!--\/\?-->\n?/g;
const VAR = /\{\{(\w+)(?:\|([^}]*))?\}\}/g;
const MARKER = /([ \t]*)<!-- @(\w[\w-]*)((?:\s+[\w-]+=(?:"[^"]*"|[^\s"]+))*)\s*-->[\s\S]*?<!-- \/@\2 -->/g;
const ARG = /([\w-]+)=(?:"([^"]*)"|([^\s"]+))/g;

function render(name, args, page) {
  let s = partials[name];
  if (s === undefined) throw new Error(`no partial "${name}"`);
  s = s.replace(COND, (_, k, op, v, body) => ((op === '=' ? (args[k] ?? '') === v : (args[k] ?? '') !== v) ? body : ''));
  const data = Object.entries(args).filter(([k]) => k.startsWith('data-')).map(([k, v]) => `${k}="${v}"`).join(' ');
  s = s.replace(/\{\{data\}\}/g, data);
  s = s.replace(VAR, (_, k, d) => args[k] ?? d ?? '');
  s = s.replace(/data-nav="([^"]+)"/g, (m, p) => (p === page ? `${m} aria-current="page"` : m));
  return s.replace(/(<[a-z][^<>]*?)\s+>/g, '$1>').replace(/\n$/, '');
}

let changed = 0;
for (const file of pages(root)) {
  if (file.startsWith(partialsDir)) continue;
  const src = readFileSync(file, 'utf8');
  if (!src.includes('<!-- @')) continue;
  const page = pageName(file);
  const out = src.replace(MARKER, (_, indent, name, argStr) => {
    const args = Object.fromEntries([...argStr.matchAll(ARG)].map((m) => [m[1], m[2] ?? m[3]]));
    return `${indent}<!-- @${name}${argStr} -->\n${render(name, args, page)}\n${indent}<!-- /@${name} -->`;
  });
  if (out !== src) {
    changed++;
    if (check) console.log(`out of date: ${relative(root, file)}`);
    else { writeFileSync(file, out); console.log(`updated ${relative(root, file)}`); }
  }
}
if (check && changed) process.exit(1);
console.log(check ? 'partials: all pages up to date' : `partials: ${changed} page(s) updated`);
