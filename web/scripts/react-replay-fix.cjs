// Build-time patch for the React that Next 15.5 ships inside itself (React 19.2 canary).
//
// The bug: while the page first comes alive in the browser, an element such as <main> can pause because a
// file it needs is still downloading (a slow phone network, a busy phone). When the file arrives, React
// resumes the element but looks for it in the wrong place in the page (inside the element instead of at
// the element), decides the page does not match, throws the server page away and draws it all again
// ("Minified React error #418"): the page flashes and anything typed so far is lost.
//
// React 19.3 fixed this in replaySuspendedUnitOfWork: before resuming a paused element it moves its place in
// the page back to the element itself. This loader copies exactly that fix into Next's copy of React (the
// normal, profiling and testing builds). It changes the code only when it finds the 19.2 code exactly once,
// inside the replay function, with every name the fix uses; when the replay function already has the fix it
// does nothing; in every other case it changes nothing and the build prints a warning, so the patch can never
// break the site and a newer Next is noticed.
const BUGGY = /(case 5:\n(\s*)resetHooksOnUnwind\((\w+)\);\n)(\s*default:\n\s*unwindInterruptedWork\(current, \3\),)/g;
// The replay functions (production: replaySuspendedUnitOfWork; development: replayBeginWork inside it), each up to
// the closing brace at its own indentation.
const REPLAY = /^([ \t]*)function (replaySuspendedUnitOfWork|replayBeginWork)\(unitOfWork\) \{$/gm;
// The module-level hydration state the fix reads and writes (declared in one var list), and the helper it calls.
const NAMES = [/^\s*(?:var )?hydrationParentFiber = null,$/m, /^\s*nextHydratableInstance = null,$/m, /^\s*isHydrating = !1,$/m, /\bfunction popToNextHostParent\(fiber\) \{/];
const FIXED = '(nextHydratableInstance = fiber.stateNode)';

function replayBodies(src) {
  const out = [];
  for (const m of src.matchAll(REPLAY)) {
    const end = src.indexOf(`\n${m[1]}}\n`, m.index);
    if (end > m.index) out.push({ start: m.index, end });
  }
  return out;
}

module.exports = function reactReplayFix(source) {
  const leave = (why) => { this.emitWarning(new Error(`react-replay-fix: ${why}; React was left as it is (${this.resourcePath})`)); return source; };
  const bodies = replayBodies(source);
  if (!bodies.length) return leave('the replay function was not found');
  const inReplay = (i) => bodies.some((b) => i > b.start && i < b.end);
  const found = [...source.matchAll(BUGGY)];
  if (!found.length) {
    // Already fixed: by this loader on an earlier pass, or by React itself (a newer Next).
    if (bodies.some((b) => source.slice(b.start, b.end).includes(FIXED))) return source;
    return leave('the React 19.2 replay code was not found and the replay function has no fix');
  }
  if (found.length !== 1) return leave(`expected the React 19.2 replay code once, found it ${found.length} times`);
  if (!inReplay(found[0].index)) return leave('the React 19.2 replay code is not inside the replay function');
  const missing = NAMES.filter((n) => !n.test(source));
  if (missing.length) return leave(`names the fix needs are missing (${missing.map(String).join(', ')})`);
  return source.replace(BUGGY, (all, head, ind, v, tail) => head
    + `${ind}var fiber = ${v};\n`
    + `${ind}fiber === hydrationParentFiber &&\n`
    + `${ind}  (isHydrating\n`
    + `${ind}    ? (popToNextHostParent(fiber),\n`
    + `${ind}      5 === fiber.tag &&\n`
    + `${ind}        null != fiber.stateNode &&\n`
    + `${ind}        (nextHydratableInstance = fiber.stateNode))\n`
    + `${ind}    : (popToNextHostParent(fiber), (isHydrating = !0)));\n`
    + tail);
};

// Lets the build check the patch on a given file (node scripts/react-replay-fix.cjs <file>...).
if (require.main === module) {
  const fs = require('node:fs');
  let bad = 0;
  for (const f of process.argv.slice(2)) {
    const warns = []; const src = fs.readFileSync(f, 'utf8');
    const out = module.exports.call({ resourcePath: f, emitWarning: (e) => warns.push(e.message) }, src);
    const again = module.exports.call({ resourcePath: f, emitWarning: (e) => warns.push(e.message) }, out);
    const ok = !warns.length && out !== src && again === out;
    if (!ok) bad++;
    console.log(`${ok ? 'patched' : 'NOT PATCHED'} ${f}${warns.length ? ` (${warns.join('; ')})` : ''}`);
  }
  process.exit(bad ? 1 : 0);
}
