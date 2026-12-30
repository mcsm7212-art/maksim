// Run against a local site with node tests/e2e/lang-switch.cjs. No sign-in needed.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.BASE || 'http://localhost:3100';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const touch of [false, true]) {
      const page = await browser.newPage(touch ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
      await page.goto(base + '/search', { waitUntil: 'networkidle' });
      const button = page.locator('header .langs summary');
      const menu = page.locator('header .langs-menu');
      const open = () => menu.waitFor({ state: 'visible', timeout: 3000 });
      const closed = () => menu.waitFor({ state: 'hidden', timeout: 3000 });
      await button.waitFor();
      await closed();
      if (touch) await button.tap();
      else await button.hover();
      await open();
      assert.equal(await menu.locator('a[aria-current="true"]').count(), 1);
      assert.ok(await menu.locator('a').count() > 1, 'Other languages are available');
      if (touch) {
        await button.tap();
        await closed();
      } else {
        await menu.locator('a').last().hover();
        await page.waitForTimeout(550); // Longer than the close delay when crossing the gap.
        assert.ok(await menu.isVisible(), 'The menu stays open over its links');
        await page.mouse.move(10, 400);
        await closed();
        await button.hover();
        await open();
        await page.keyboard.press('Escape');
        await closed();
        assert.ok(await button.evaluate(el => el === document.activeElement), 'Escape returns focus');
      }
      await page.close();
      console.log('OK: language picker by ' + (touch ? 'tap' : 'hover'));
    }
  } finally { await browser.close(); }
})();
