/**
 * Inspector: looks at one open page the way a careful tester with a ruler would.
 *
 *  - covered:      a button or link that cannot be pressed because something else lies on top of it
 *                  (each control is scrolled to the middle of the screen and the browser is asked what is under its center)
 *  - overlap:      two controls drawn on top of each other
 *  - small_tap:    on a phone, a control smaller than 32 px (hard to hit with a finger; under 24 px fails WCAG 2.2)
 *  - crowded:      on a phone, two small controls closer than 4 px to each other
 *  - cut_text:     a button, chip or label whose text is cut off
 *  - sticks_out:   a button or field that pokes out of its card (a long label that does not wrap)
 *  - low_contrast: text too pale for its background (WCAG AA: 4.5:1, large text 3:1)
 *  - unnamed:      a button, link or field with no name (screen readers and voice control cannot use it)
 *  - tiny_text:    on a phone, text smaller than 11 px
 *  - layout_shift: the page jumps while loading (Cumulative Layout Shift above 0.1)
 *
 * Bad elements get a data-nf-bad attribute so a screenshot can outline them.
 */
/* eslint-disable no-undef */
const INIT = () => {
  window.__cls = 0;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* old browser */ }
};

function inspectInPage({ phone }) {
  const out = { covered: [], overlap: [], small: [], crowded: [], cut: [], out: [], contrast: [], unnamed: [], tinyText: [], cls: Math.round((window.__cls || 0) * 1000) / 1000, checked: 0 };
  const clean = (s) => (s || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const nameOf = (e) => clean(e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || e.getAttribute('placeholder') || e.getAttribute('name') || e.value || (e.querySelector('img[alt]') || {}).alt);
  const cls = (e) => (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const desc = (e) => `${e.tagName.toLowerCase()}${cls(e)} “${nameOf(e)}”`;
  const shown = (e) => {
    // checkVisibility also sees a parent at opacity 0 (closed menus and panels that fade in)
    if (e.checkVisibility && !e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (e.offsetParent !== null || s.position === 'fixed');
  };
  const mark = (e, why) => { if (!e.hasAttribute('data-nf-bad')) e.setAttribute('data-nf-bad', why); };
  const skip = (e) => e.closest('.leaflet-container, [aria-hidden="true"], [inert], .sr-only, .visually-hidden');
  const targets = [...document.querySelectorAll('a[href], button, summary, select, input:not([type=hidden]), textarea, [role=button]')]
    .map((e) => (e.matches('input[type=checkbox], input[type=radio], input[type=file]') && e.closest('label') ? e.closest('label') : e))
    .filter((e, i, a) => a.indexOf(e) === i && !skip(e) && !e.disabled && shown(e));
  out.checked = targets.length;
  const sx = scrollX, sy = scrollY;

  // 1. Covered: scroll each control to the middle and ask what is really under its center.
  for (const e of targets.slice(0, 160)) {
    const st = getComputedStyle(e); if (st.position === 'fixed' || st.position === 'sticky' || st.pointerEvents === 'none') continue;
    if (st.position === 'absolute' && !e.innerText.trim() && e.tagName === 'A') continue; // an empty overlay link under a whole card: its content sits on top by design
    e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue; // inside a scroll strip: not our question here
    const mine = (h) => h && (h === e || e.contains(h) || h.contains(e) || (e.tagName === 'LABEL' && e.control === h) || (h.tagName === 'LABEL' && h.control === e) || (h.closest('label') && h.closest('label').control === e));
    const hit = document.elementFromPoint(x, y);
    if (!hit || mine(hit)) continue;
    // A big card link with avatars or buttons on top is still pressable around them: try four more points.
    const more = [[0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]].map(([fx, fy]) => [b.left + b.width * fx, b.top + b.height * fy]).filter(([px, py]) => px >= 0 && py >= 0 && px < innerWidth && py < innerHeight);
    if (more.some(([px, py]) => mine(document.elementFromPoint(px, py)))) continue;
    out.covered.push(`${desc(e)} is under ${hit.tagName.toLowerCase()}${cls(hit)}${hit.closest('.bnav') ? ' (the bottom menu)' : hit.closest('header') ? ' (the top bar)' : ''}`); mark(e, 'covered');
  }
  scrollTo({ left: sx, top: sy, behavior: 'instant' });

  // 2–3. Size and spacing, in page coordinates.
  // Fixed bars (top bar, bottom menu) move with the scroll: their distance to page content means nothing.
  const pinned = (e) => { for (let a = e; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const R = targets.filter((e) => !(e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.closest('p, li, small, label, .mu, .xs, .sm, .note, td')) && !pinned(e))
    .map((e) => { const b = e.getBoundingClientRect(); return { e, l: b.left + scrollX, t: b.top + scrollY, r: b.right + scrollX, b: b.bottom + scrollY, w: b.width, h: b.height }; });
  if (phone) {
    for (const x of R) if (x.h < 32 || x.w < 32) {
      if (x.e.matches('input, textarea, select') && x.h >= 32) continue;
      out.small.push(`${desc(x.e)} ${Math.round(x.w)}×${Math.round(x.h)}px${x.h < 24 || x.w < 24 ? ' (under 24)' : ''}`); mark(x.e, 'small');
    }
  }
  const nested = (a, b) => a.e.contains(b.e) || b.e.contains(a.e) || (a.e.tagName === 'LABEL' && a.e.control === b.e) || (b.e.tagName === 'LABEL' && b.e.control === a.e);
  for (let i = 0; i < R.length && i < 200; i++) for (let j = i + 1; j < R.length && j < 200; j++) {
    const a = R[i], b = R[j]; if (nested(a, b)) continue;
    const dx = Math.max(a.l, b.l) - Math.min(a.r, b.r), dy = Math.max(a.t, b.t) - Math.min(a.b, b.b);
    if (dx < -2 && dy < -2) {
      // A small button placed on a big card (save, compare) is on purpose; only a partial collision is a bug.
      const inside = (x, y) => x.l >= y.l - 2 && x.r <= y.r + 2 && x.t >= y.t - 2 && x.b <= y.b + 2;
      if (!inside(a, b) && !inside(b, a)) { out.overlap.push(`${desc(a.e)} and ${desc(b.e)}`); mark(a.e, 'overlap'); mark(b.e, 'overlap'); }
      continue;
    }
    if (!phone) continue;
    const gap = Math.max(dx, dy);
    const same = a.e.tagName === 'A' && b.e.tagName === 'A' && a.e.href && a.e.href === b.e.href; // a photo and a name that open the same page
    if (!same && gap >= 0 && gap < 4 && (dx < 0 || dy < 0) && Math.min(a.h, b.h) < 40) { out.crowded.push(`${desc(a.e)} and ${desc(b.e)} are ${Math.round(gap)}px apart`); mark(a.e, 'crowded'); }
  }

  // 3b. Sticks out of its card: a control wider than the card it sits in (seen: a long Spanish button label on a phone).
  for (const e of targets) {
    const card = e.parentElement && e.parentElement.closest('.card, .formcard, .notes-box'); if (!card || !shown(card)) continue;
    const b = e.getBoundingClientRect(), c = card.getBoundingClientRect(); if (b.width < 2) continue;
    if (b.right > c.right + 2 || b.left < c.left - 2) { out.out.push(`${desc(e)} pokes ${Math.round(Math.max(b.right - c.right, c.left - b.left))}px out of its card`); mark(e, 'out'); }
  }

  // 4. Cut text.
  // Any box that hides what sticks out, with text wider than the box (a long word cut in the middle, a button label cut).
  let cutN = 0;
  for (const e of document.querySelectorAll('body *')) {
    if (cutN > 1500) break; cutN++;
    const s = getComputedStyle(e);
    if (!(s.overflowX === 'hidden' || s.overflowX === 'clip' || s.textOverflow === 'ellipsis')) continue;
    if (e.scrollWidth <= e.clientWidth + 2 || !shown(e) || skip(e) || !clean(e.innerText)) continue;
    // A chat preview or a long name ending in “…” is shortened on purpose; on a button or chip it is still a problem.
    if (s.textOverflow === 'ellipsis' && !e.closest('button, .btn, .chip, summary, label, [role=button], .seg')) continue;
    // only when the part that sticks out is text, not a picture or a scroll strip
    const r = e.getBoundingClientRect(); let textOut = false;
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n && !textOut; n = w.nextNode()) { if (!n.textContent.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(n); for (const b of rg.getClientRects()) if (b.right > r.right + 2 || b.left < r.left - 2) { textOut = true; break; } }
    if (textOut) { out.cut.push(`${desc(e)}`); mark(e, 'cut'); }
  }

  // 5. Contrast: text color against the first solid background behind it.
  // Colours come back as rgb() or, for color-mix()/oklch(), in other notations: those are painted on a 1-pixel canvas and read back.
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c) => {
    const m = c.match(/^rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
    if (!c || c === 'transparent' || !cx) return null;
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const hex = ({ r, g, b }) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  // Semi-transparent layers (glass cards) are mixed over what lies under them, the way the eye sees them.
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const bgOf = (e) => {
    const layers = [];
    for (let a = e; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.backgroundImage && s.backgroundImage !== 'none') return null; // a picture or gradient: cannot judge
      if (Number(s.opacity) < 0.95 && a !== document.documentElement) return null;
      const c = rgb(s.backgroundColor); if (c && c.a > 0.9) return layers.reduceRight((acc, l) => over(l, acc), c);
      if (c && c.a > 0.02) layers.push(c);
    }
    return layers.reduceRight((acc, l) => over(l, acc), rgb(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 });
  };
  const seen = new Set(); let n = 0;
  for (const e of document.querySelectorAll('body *')) {
    if (n > 400) break;
    if (!e.childNodes.length || ![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim().length > 1)) continue;
    if (!shown(e) || skip(e) || e.closest('button:disabled, [aria-disabled="true"], .leaflet-container')) continue;
    n++;
    const s = getComputedStyle(e); const fg = rgb(s.color); const bg = bgOf(e); if (!fg || !bg) continue;
    const mix = fg.a < 1 ? { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) } : fg;
    const [L1, L2] = [lum(mix), lum(bg)].sort((x, y) => y - x); const ratio = (L1 + 0.05) / (L2 + 0.05);
    const px = parseFloat(s.fontSize); const large = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) {
      const k = `${hex(mix)} on ${hex(bg)}`; if (seen.has(k)) continue; seen.add(k);
      out.contrast.push(`${k} is ${ratio.toFixed(1)}:1 (needs ${large ? 3 : 4.5}) in ${e.tagName.toLowerCase()}${cls(e)} “${clean(e.innerText).slice(0, 30)}”`); mark(e, 'contrast');
    }
    if (phone && px < 11 && clean(e.innerText).length > 2 && !e.closest('sup, sub, .badge, .leaflet-container')) { out.tinyText.push(`${Math.round(px * 10) / 10}px: ${e.tagName.toLowerCase()}${cls(e)} “${clean(e.innerText).slice(0, 30)}”`); mark(e, 'tiny'); }
  }

  // 6. Unnamed controls.
  for (const e of targets) {
    if (e.tagName === 'LABEL') continue;
    const named = nameOf(e) || e.getAttribute('aria-labelledby') || (e.labels && e.labels.length && clean(e.labels[0].innerText));
    if (!named) { out.unnamed.push(`${e.tagName.toLowerCase()}${cls(e)}${e.getAttribute('href') ? ' → ' + e.getAttribute('href').slice(0, 40) : ''}`); mark(e, 'unnamed'); }
  }
  for (const k of Object.keys(out)) if (Array.isArray(out[k])) out[k] = [...new Set(out[k])].slice(0, 6);
  return out;
}

const KINDS = { covered: 'covered', overlap: 'overlap', small: 'small_tap', crowded: 'crowded', cut: 'cut_text', out: 'sticks_out', contrast: 'low_contrast', unnamed: 'unnamed', tinyText: 'tiny_text' };

/** Runs the inspector on an open page. Returns [{ kind, msg }] and a screenshot with bad elements outlined (when asked). */
async function inspectPage(page, { phone, shotPath } = {}) {
  const r = await page.evaluate(inspectInPage, { phone: Boolean(phone) });
  const found = [];
  for (const [k, kind] of Object.entries(KINDS)) for (const msg of r[k]) found.push({ kind, msg });
  if (r.cls > 0.1) found.push({ kind: 'layout_shift', msg: `the page jumps while loading (layout shift ${r.cls})` });
  let shot = null;
  if (found.length && shotPath) {
    try {
      await page.addStyleTag({ content: '[data-nf-bad]{outline:3px solid #ff2d55!important;outline-offset:2px!important}[data-nf-bad="covered"],[data-nf-bad="overlap"]{outline-color:#ff00d4!important}' });
      await page.evaluate(() => { const e = document.querySelector('[data-nf-bad="covered"], [data-nf-bad="overlap"], [data-nf-bad]'); if (e) e.scrollIntoView({ block: 'center', behavior: 'instant' }); });
      await page.screenshot({ path: shotPath, timeout: 8000 }); shot = shotPath;
    } catch { /* a screenshot is a bonus */ }
  }
  await page.evaluate(() => document.querySelectorAll('[data-nf-bad]').forEach((e) => e.removeAttribute('data-nf-bad'))).catch(() => {});
  return { found, shot, checked: r.checked, cls: r.cls };
}

module.exports = { INIT, inspectPage };
