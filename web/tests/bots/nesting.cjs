// Finds tag nesting in server HTML that a browser silently rebuilds (a link inside a link, a block inside <p>, a form
// inside a form, a button inside a button). The browser's fix makes the page differ from what React expects, and React
// then throws away the server page (minified error #418) — slower pages and lost input on phones.
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const CLOSES_P = new Set('address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre section table ul'.split(' '));
const INTERACTIVE = new Set(['a', 'button', 'select', 'textarea', 'details', 'label']);
function where(stack) {
  return stack.slice(-3).map((e) => e.name + (e.cls ? '.' + e.cls.split(/\s+/)[0] : '')).join(' > ');
}
function nestErrors(html) {
  const out = []; const stack = [];
  const re = /<!--[\s\S]*?-->|<(script|style|template|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let m;
  while ((m = re.exec(html))) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    if (m[1]) { // raw-text element: treat as open+close, but still check its own placement
      const name = m[1].toLowerCase();
      if (name === 'textarea' && stack.some((e) => e.name === 'button')) out.push(`textarea inside button (${where(stack)})`);
      continue;
    }
    const name = m[2].toLowerCase(); const attrs = m[3] || '';
    if (tok.startsWith('</')) {
      const i = stack.map((e) => e.name).lastIndexOf(name);
      if (i >= 0) stack.length = i;
      continue;
    }
    const cls = (attrs.match(/\sclass="([^"]*)"/) || [])[1] || '';
    const open = (n) => stack.some((e) => e.name === n);
    const svg = open('svg') || open('math');
    if (!svg) {
      const top = stack[stack.length - 1];
      if (name === 'a' && open('a')) out.push(`link inside a link (${where(stack)} > a${cls ? '.' + cls.split(/\s+/)[0] : ''})`);
      if (name === 'form' && open('form')) out.push(`form inside a form (${where(stack)})`);
      if (name === 'button' && open('button')) out.push(`button inside a button (${where(stack)})`);
      if (INTERACTIVE.has(name) && name !== 'button' && open('button')) out.push(`${name} inside a button (${where(stack)})`);
      if (CLOSES_P.has(name) && top && top.name === 'p') out.push(`${name} inside <p> (${where(stack)})`);
      if (CLOSES_P.has(name) && stack.length && stack[stack.length - 1].name !== 'p' && open('p')) {
        // a block deeper inside <p> through inline tags also closes the paragraph
        const pi = stack.map((e) => e.name).lastIndexOf('p');
        if (stack.slice(pi + 1).every((e) => !CLOSES_P.has(e.name) && !['li', 'td', 'th', 'button', 'object'].includes(e.name))) out.push(`${name} inside <p> (${where(stack)})`);
      }
      if (name === 'li' && top && top.name === 'li') out.push(`li directly inside li (${where(stack)})`);
      if (name === 'tr' && top && top.name === 'table') out.push(`tr without tbody (${where(stack)})`);
    }
    if (VOID.has(name) || /\/\s*$/.test(attrs) && svg) continue;
    if (/\/\s*$/.test(attrs) && ['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'use', 'stop'].includes(name)) continue;
    stack.push({ name, cls });
  }
  return [...new Set(out)];
}
module.exports = { nestErrors };
if (require.main === module) {
  const fs = require('fs');
  for (const f of process.argv.slice(2)) { const e = nestErrors(fs.readFileSync(f, 'utf8')); console.log(f, e.length ? e : 'ok'); }
}
