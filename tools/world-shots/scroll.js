const pw = require(process.env.PW_PATH);
(async () => {
  const browser = await pw.chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.stack)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text() + ' @ ' + JSON.stringify(m.location())));
  await page.goto('http://localhost:4173/', { waitUntil: 'load' });
  try { await page.waitForFunction('window.__world && window.__world.ready', null, { timeout: 30000 }); } catch (e) { console.log('NOT READY', errs.join(' || '), await page.evaluate(() => JSON.stringify(window.__world) + ' gsap:' + !!window.gsap + ' lenis:' + !!window.Lenis + ' cls:' + document.documentElement.className)); await browser.close(); return; }
  console.log('libs', await page.evaluate(() => [!!window.gsap, !!window.ScrollTrigger, !!window.Lenis].join()));
  await page.mouse.move(700, 450);
  const read = () => page.evaluate(() => ({ p: +window.__world.p.toFixed(3), y: Math.round(scrollY), active: document.querySelector('.anchors .is-active')?.textContent }));
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 900); await page.waitForTimeout(250); }
  await page.waitForTimeout(2500);
  console.log('after wheel down', JSON.stringify(await read()));
  await page.screenshot({ path: 'scroll-down.png' });
  // nav anchor jump
  await page.click('.anchors a[data-anchor="crew"]');
  await page.waitForTimeout(4000);
  console.log('after Crew click', JSON.stringify(await read()));
  await page.screenshot({ path: 'scroll-crew.png' });
  // scroll back up to top
  for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, -1200); await page.waitForTimeout(60); }
  await page.waitForTimeout(3500);
  console.log('after wheel up', JSON.stringify(await read()));
  await page.screenshot({ path: 'scroll-top.png' });
  console.log(errs.join('\n') || 'no errors');
  await browser.close();
})();
