import type { Problem, Thing } from './types';

/** The rows of an opened thing, in groups: first the row that replaces or installs the thing itself, then what is broken,
 *  then other work. lib/house.json keeps them in this order, so a row's number is its place in the thing's list and the
 *  same number stands on its point in the picture. A thing with nothing to break (a wall, a bookcase) is one plain list. */
export type Rows = { /** the heading over the group */ h: 'pick' | 'more' | null; l: { p: Problem; i: number }[] };
export function rowsOf(z: Thing): Rows[] {
  const l = z.p.map((p, i) => ({ p, i })), kind = (k?: 1 | 2) => l.filter((x) => x.p.k === k);
  const all: Rows[] = kind().length ? [{ h: null, l: kind(1) }, { h: 'pick', l: kind() }, { h: 'more', l: kind(2) }] : [{ h: null, l }];
  return all.filter((g) => g.l.length);
}
