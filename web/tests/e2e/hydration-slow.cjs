// A first visit on a slow phone: the small file of the error page (app/error, which every page's layout refers to)
// arrives late. With the React that Next 15.5 ships, the page then threw "Minified React error #418" and was drawn
// again from scratch (scripts/react-replay-fix.cjs fixes that while building). Each page is opened in a fresh browser
// with that file held back, twice; it passes when the late file was really asked for, no hydration error happened and
// React's server markers are still in the page (a page drawn again from scratch has none). Local site only.
// An address no page matches (/zz/not/real) gets a 404 page drawn on the server, so it is checked like the others. A short
// address with no such pro (/zz-not-real) is different: the page itself calls notFound(), and Next 15.5 then sends an empty
// page that the browser draws (live too), so there are no server markers to lose; that one passes when the browser shows the
// "not found" text without a hydration error.
const { chromium } = require('playwright');
const B = process.env.BASE || 'http://localhost:3100';
const DELAYS = [500, 900];
const PAGES = ['/', '/companies', '/terms', '/search', '/questions', '/join', '/zz/not/real', '/zz-not-real'];
const DRAWN_BY_BROWSER = new Set(['/zz-not-real']);
(async () => {
  const b = await chromium.launch(); let ok = 0;
  const chk = (c, m) => { if (!c) throw new Error(m); ok++; console.log('✓', m); };
  try {
    for (const u of PAGES) {
      const seen = [];
      for (const delay of DELAYS) {
        const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        let held = 0;
        await c.route(/\/_next\/static\/chunks\/app\/error-[^/]+\.js$/, async (r) => { held++; await new Promise((go) => setTimeout(go, delay)); try { await r.continue(); } catch { /* page closed */ } });
        await c.route((x) => !['127.0.0.1', 'localhost'].includes(new URL(x).hostname), (r) => r.abort());
        const p = await c.newPage(); const errs = [];
        p.on('pageerror', (e) => errs.push(e.message.slice(0, 120)));
        p.on('console', (m) => { if (m.type() === 'error' && /418|423|hydrat/i.test(m.text())) errs.push(m.text().slice(0, 120)); });
        await p.goto(B + u, { waitUntil: 'load', timeout: 30000 });
        await p.waitForTimeout(delay + 900);
        const markers = await p.evaluate(() => { let k = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT); while (w.nextNode()) k++; return k; });
        const hyd = errs.filter((e) => /418|423|hydrat/i.test(e));
        if (!held) throw new Error(`${u}: the error page's file was never asked for, so this check proves nothing (did Next rename it?)`);
        if (DRAWN_BY_BROWSER.has(u)) {
          const shown = await p.locator('main h2', { hasText: /could not be found/i }).isVisible().catch(() => false);
          if (hyd.length || !shown || errs.length) throw new Error(`${u} with the file ${delay} ms late: ${[...hyd, ...errs].join(' | ') || 'the "not found" text is not shown'}`);
          seen.push(`${delay} ms: drawn by the browser, "not found" shown`);
          await c.close(); continue;
        }
        if (hyd.length || markers === 0) throw new Error(`${u} with the file ${delay} ms late: ${hyd.join(' | ') || 'no server markers left'} (comments in the page: ${markers})`);
        seen.push(`${delay} ms: ${markers} markers`);
        await c.close();
      }
      chk(true, DRAWN_BY_BROWSER.has(u) ? `${u} shows its "not found" text without a hydration error while the error page's file is late (${seen.join(', ')})` : `${u} opens without a redraw while the error page's file is late (${seen.join(', ')})`);
    }
    console.log('passed', ok);
  } catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
  await b.close();
})();
