// Every sentence / list item of the old /blog (git HEAD~ref, default the last commit before the rebuild)
// must still be on the new page. Punctuation and whitespace are ignored (labels get their colon from CSS).
//   node tools/blog-textcheck.mjs [ref]
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const ref = process.argv[2] || '0ce12af';
const old = execSync(`git show ${ref}:public/blog.html`, { encoding: 'utf8' });
const now = readFileSync('public/blog.html', 'utf8');
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, ' ')
  .replace(/<\/(p|li|h1|h2|a|dt|dd|div)>/g, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const body = old.slice(old.indexOf('<section class="blog-section">'), old.indexOf('</section>'));
const units = text(body).split(/\n|(?<=[.?!])\s+/).map((s) => s.trim()).filter((s) => norm(s).length > 3);
const hay = norm(text(now.slice(now.indexOf('<main'), now.indexOf('</footer>'))));
const missing = units.filter((u) => !hay.includes(norm(u)));
console.log(`${units.length - missing.length}/${units.length} sentences present`);
if (missing.length) { console.log('missing:\n  ' + missing.join('\n  ')); process.exitCode = 1; }
