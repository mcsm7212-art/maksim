// Renders the link-preview pictures public/og.png (site) and public/og-join.png (pros) with the site's own fonts.
// Needs the site running locally:  node scripts/og-cards.cjs [http://localhost:3100]
// After it runs, shrink them:  python3 -c "from PIL import Image; [Image.open(f).convert('RGB').save(f, optimize=True) for f in ['public/og.png','public/og-join.png']]"
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:3100';
const CARDS = {
  'og.png': { kicker: 'MARKETPLACE · BAY AREA', a: 'Pick your pro.', b: 'Only they will call you.', sub: 'Plumbers, electricians, handymen and builders.<br>Every profile shows its checks. Free for clients.' },
  'og-join.png': { kicker: 'FOR PROS &amp; COMPANIES · BAY AREA', a: 'No lead fees.', b: 'Clients pick you<br>by name.', sub: 'Free during the launch.<br>Your reviews and job counts stay yours.' },
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await p.goto(BASE + '/rules', { waitUntil: 'load' }); // any page: it loads the fonts
  for (const [file, c] of Object.entries(CARDS)) {
    await p.evaluate((c) => {
      document.getElementById('og')?.remove();
      // Laid over the page (the page itself is left alone, so React does not redraw over it).
      document.documentElement.insertAdjacentHTML('beforeend', `
      <div id="og" style="position:fixed;inset:0;width:1200px;height:630px;background:#0C0C0E;overflow:hidden;font-family:var(--f-inter),sans-serif;color:#F2ECE4;z-index:99999">
        <div style="position:absolute;left:520px;top:-140px;width:900px;height:900px;border-radius:50%;background:radial-gradient(circle,#211C18 0%,#17140F 45%,#0C0C0E 70%)"></div>
        <img src="/emblem.png" style="position:absolute;left:740px;top:167px;width:296px;height:296px">
        <div style="position:absolute;left:72px;top:96px">
          <div style="font-size:60px;font-weight:700;letter-spacing:-1px">NovaFides</div>
          <div style="font-size:20px;font-weight:600;color:#D8A06E;letter-spacing:1px;margin-top:4px">${c.kicker}</div>
          <div style="font-size:58px;font-weight:700;line-height:1.12;margin-top:${c.b.includes('<br>') ? 58 : 66}px;letter-spacing:-.5px">${c.a}<br><span style="color:#D8A06E">${c.b}</span></div>
          <div style="font-size:25px;color:#B9B0A6;line-height:1.45;margin-top:28px">${c.sub}</div>
        </div>
      </div>`);
    }, c);
    await p.waitForFunction(() => [...document.querySelectorAll('#og img')].every((i) => i.complete && i.naturalWidth > 0));
    await p.evaluate(() => document.fonts.ready);
    await p.locator('#og').screenshot({ path: path.join(__dirname, '..', 'public', file) });
    console.log('wrote public/' + file);
  }
  await b.close();
})();
