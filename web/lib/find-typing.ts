// Names of pros and companies in the suggestions while a client types ("max so…"): which words to ask the server about,
// whom to show for them, and when Enter means a name. Shared by the search box (components/SearchBox.tsx) and /api/find.
// How a whole word fits a name: lib/find-name.ts. The names themselves: lib/names-index.ts.
import type { Trade } from './catalog';
import { callName } from './display-name';
import { searchRanked, typoFix } from './find-jobs';
import { nameFit, plainName, soundKey } from './find-name';
import { confident, knows } from './search';
import { nobodyFor, placeIn, whoAsked } from './who-asked';

/** One suggestion: only what the profile shows to everybody. `firm`: the company a technician works in, or the pro's own business name. */
export type Found = { kind: 'pro' | 'co'; slug: string; name: string; trade: Trade; custom: string | null; firm: string | null; area: string; fresh: boolean; paused: boolean; /** 4 the whole name … 1 a start or a slip */ fit: number };
type Named = Pick<Found, 'kind' | 'name' | 'firm'>;
const namesOf = (n: Named) => [n.name, n.kind === 'pro' ? n.firm : null];
/** Words as plainName reads them ("Fix-It" is two, "Nick's" one), still in the letters they were typed in. */
const split = (s: string) => s.split(/[^\p{L}\p{N}'’`.]+/u).filter(Boolean);
/** More words than this tell a problem, not a name. */
const NAME_WORDS = 5;

/** The words worth a question to the server, written one way, or null: one word needs three letters, the last of several two. */
export function askWords(q: string): string | null {
  const w = split(q.toLowerCase()), s = w.join(' '), last = (w[w.length - 1] ?? '').replace(/['’`.]/g, '');
  return w.length <= NAME_WORDS && s.length <= 80 && last.length >= (w.length > 1 ? 2 : 3) ? s : null;
}

/** "max so" → "max": two letters find nobody by themselves, so everybody who fits the words before them is looked through.
 *  Null when the last word is long enough to be searched as it is. */
export function wordsBefore(q: string): string | null {
  const w = split(q); return w.length > 1 && plainName(w[w.length - 1]).length < 3 ? w.slice(0, -1).join(' ') : null;
}

/** How well words still being typed fit a name: as nameFit, and 1 when the last word only begins a word of that name
 *  ("max s"; "franc" on the way to "Francisco"). It is tried as if it were typed to the end, so a trade word alone
 *  ("plu") still finds nobody. */
export function typingFit(typed: string, names: (string | null | undefined)[]): number {
  const f = nameFit(typed, names); if (f) return f;
  const w = split(typed), last = w.pop() ?? '', p = plainName(last), s = soundKey(last); if (!s || (!w.length && p.length < 3)) return 0;
  const begins = (x: string) => x.startsWith(p) || (w.length > 0 && soundKey(x).startsWith(s));
  return names.some((n) => plainName(n ?? '').split(' ').some((x) => begins(x) && nameFit([...w, x].join(' '), [n]) > 0)) ? 1 : 0;
}

/** Whom to show for the words typed so far, the closest first. A technician found only by the company's name gives way to
 *  the company itself: a company is one line for its whole team. */
export function namesFor<T extends Named>(typed: string, list: T[], limit = 4): (T & { fit: number })[] {
  const hits = list.map((n) => ({ ...n, fit: typingFit(typed, namesOf(n)) })).filter((n) => n.fit > 0);
  const cos = new Set(hits.filter((n) => n.kind === 'co').map((n) => n.name));
  return hits.filter((n) => n.kind === 'co' || !n.firm || !cos.has(n.firm) || typingFit(typed, [n.name]) > 0).sort((a, b) => b.fit - a.fit).slice(0, limit);
}

// A trade word alone leads to these jobs, in any of the three languages.
const VISITS = new Set(['plumbing-diagnostic-visit', 'electrical-diagnostic-visit', 'small-repairs-hourly']);
/** Whether the words hold a name, so Enter must not read them as a job only. The job search is sure of a roof for "Tom
 *  Tech" and of a plumber's visit for "Alpha Plumbing": a word that means nothing to it is part of a name found, or
 *  stands beside a trade or business word (then it may be a name also before the names have come). Beside a job ("repair
 *  the faucet") small words and actions are no name; beside a trade alone ("Quality Plumbing") any word may be one. */
export function holdsName(q: string, names: Named[]): boolean {
  const w = split(q); if (w.length > NAME_WORDS) return false;
  const trade = VISITS.has(searchRanked(q, null, 1)[0]?.s.id), business = w.length > 1 && (trade || callName(q) === q.trim());
  return w.some((x) => /\p{L}/u.test(x) && (names.some((n) => nameFit(x, namesOf(n)) > 0) || (business && (trade || !knows(x)))) && !searchRanked(x, null, 1, true).length);
}
/**
 * Where Enter leads when no row is picked: the job the words surely name (its id), the one person or company whose whole
 * name they are, or null: the results page reads the words. It opens the list of a trade ("plumber near me"), shows the
 * people found by a part of a name, says that nobody does this work here yet, or asks which job it is. A place among the
 * words ("toilet san mateo") is not to be lost, so they stay together.
 */
export function onEnter<T extends Named & { fit: number }>(q: string, trade: Trade | null | undefined, names: T[]): string | T | null {
  const r = searchRanked(q, trade, 7), whole = names.filter((n) => n.fit === 4);
  if (confident(r) && typoFix(q, trade) === null && !placeIn(q) && !whoAsked(q) && !nobodyFor(q) && !holdsName(q, names)) return r[0].s.id;
  return whole.length === 1 ? whole[0] : null;
}
/** The words for the results page, which reads whole words: a last word typed by half ("max so") is left out when it only
 *  began the names that were found. */
export function pageWords(q: string, names: Named[]): string {
  return names.length && !names.some((n) => nameFit(q, namesOf(n)) > 0) ? split(q).slice(0, -1).join(' ') || q.trim() : q.trim();
}
