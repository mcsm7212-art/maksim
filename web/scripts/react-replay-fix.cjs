// Build-time patch for the React that Next 15.5 ships inside itself (React 19.2 canary).
//
// The bug: while the page first comes alive in the browser, an element such as <main> can pause because a
// file it needs is still downloading (a slow phone network, a busy phone). When the file arrives, React
// resumes the element but looks for it in the wrong place in the page (inside the element instead of at
// the element), decides the page does not match, throws the server page away and draws it all again
// ("Minified React error #418"): the page flashes and anything typed so far is lost.
//
// React 19.3 fixed this in replaySuspendedUnitOfWork: before resuming a paused element it moves its place in
// the page back to the element itself. This loader copies exactly that fix into Next's copy of React. When
// the code is already fixed (a newer Next) it does nothing; when the code looks different it changes
// nothing and the build prints a warning, so the patch can never break the site.
const BUGGY = /(case 5:\n(\s*)resetHooksOnUnwind\((\w+)\);\n)(\s*default:\n\s*unwindInterruptedWork\(current, \3\),)/g;

module.exports = function reactReplayFix(source) {
  if (source.includes('(nextHydratableInstance = fiber.stateNode)')) return source; // React has the fix already
  const found = source.match(BUGGY) || [];
  if (found.length !== 1) {
    this.emitWarning(new Error(`react-replay-fix: expected the React 19.2 replay code once, found it ${found.length} times; React was left as it is (${this.resourcePath})`));
    return source;
  }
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
