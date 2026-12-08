// Compose a labelled contact sheet (JPEG) from screenshots, rendered in Chromium.
//   PW_PATH=… node tools/qa/sheet.cjs <out.jpg> --cols=2 --w=480 "label|path.png" "label|path.png" …
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d;
const [out, ...cells] = args.filter((a) => !a.startsWith('--'));
const cols = +opt('cols', 2), w = +opt('w', 480), title = opt('title', '');

(async () => {
  const items = cells.map((c) => { const [label, file] = c.includes('|') ? c.split('|') : [path.basename(c), c]; return { label, src: 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') }; });
  const html = `<!doctype html><body style="margin:0;background:#081b29;font:600 13px Inter,system-ui,sans-serif;color:#f8c77a">
    ${title ? `<div style="padding:10px 12px;font-size:16px;color:#f4f7fa">${title}</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(${cols},${w}px);gap:6px;padding:6px">
    ${items.map((i) => `<figure style="margin:0;position:relative"><img src="${i.src}" style="width:${w}px;display:block"><figcaption style="position:absolute;left:6px;top:4px;text-shadow:0 1px 3px #000">${i.label}</figcaption></figure>`).join('')}
    </div></body>`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: cols * (w + 6) + 6, height: 400 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 80 });
  await browser.close();
  console.log('wrote', out);
})();
