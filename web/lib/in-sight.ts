/** An answer that came up where nobody reads it: under the header, below the edge, or under the writing box of a chat (which grows when the
 *  signal is gone, so the lower third of the screen counts as hidden). It is brought to the middle, or under the header when it is too long for
 *  that; one that lies in sight stays where it is.
 *  `low`: from where on the foot of the screen counts as hidden. */
export function intoSight(e: Element | null | undefined, low = 2 / 3) {
  const r = e?.getBoundingClientRect(); if (!e || !r?.height) return;
  const top = document.elementFromPoint(r.left + 8, r.top + 4);
  if (r.bottom > innerHeight * low || !top || !(e.contains(top) || top.contains(e))) e.scrollIntoView({ block: r.height < innerHeight * low - 80 ? 'center' : 'start' });
}
/** The answer of a form that goes away when its work is done: the place that comes with the refreshed page (a review that is saved now),
 *  looked for until it is there (ten seconds). */
export function soonInSight(id: string, tries = 40) {
  const e = document.getElementById(id);
  if (e?.getBoundingClientRect().height) requestAnimationFrame(() => intoSight(e, .87)); else if (tries) setTimeout(() => soonInSight(id, tries - 1), 250);
}
