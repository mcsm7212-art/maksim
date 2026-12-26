/** An answer that came up where nobody reads it: under the header, below the edge, or under the writing box of a chat (which grows when the
 *  signal is gone, so the lower third of the screen counts as hidden). It is brought to the middle; one that lies in sight stays where it is. */
export function intoSight(e: Element | null | undefined) {
  const r = e?.getBoundingClientRect(); if (!e || !r?.height) return;
  const top = document.elementFromPoint(r.left + 8, r.top + 4);
  if (r.bottom > innerHeight * 2 / 3 || !top || !(e.contains(top) || top.contains(e))) e.scrollIntoView({ block: 'center' });
}
