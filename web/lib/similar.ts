// Questions that say the same thing: while a person types one, the page shows what was asked and answered already. Words are
// compared by what they mean (lib/search.ts): "капает кран" finds "Why does my faucet drip at night?". Pure, no network.
// Who reads the questions: app/api/similar/route.ts.
import { norm, topicsOf } from './search';

export type Topics = ReturnType<typeof topicsOf>;
/** Topics that alone say little: water and a kitchen stand in very different questions. */
const WEAK = new Set(['water', 'new', 'kitchen', 'bathroom', 'smells', 'wholehome']);
/** Troubles: they tell two questions about one thing apart ("the faucet drips", "which faucet to buy"). */
const TROUBLE = new Set(['leak', 'clog', 'noise', 'running', 'spark', 'flicker', 'rusty', 'burst', 'crack', 'descale']);
/** Words every question is made of: two questions are not alike because both begin with "why does". */
const PLAIN = new Set(topicsOf('why does do did how who whom what when where which can could should would will was were are this that these there from have has had need keep keeps get gets really normal please help '
  + 'почему зачем когда что чего это этот как какой где кто можно нужно надо если или есть был была постоянно подскажите помогите '
  + 'por porque como cuando donde cual quien esta este esto hay puede puedo debo tengo para sigue necesito ayuda').words);
const weigh = (k: string) => (WEAK.has(k) ? 1 : TROUBLE.has(k) ? 2 : 3);
const alike = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** Fewer letters or words than this say nothing yet. */
export const enoughToCompare = (typed: string) => norm(typed).length >= 8 && norm(typed).split(' ').length >= 2;

/** 0…1: how much of what `mine` says is in `other`; 0 when too little is common to call the two alike. */
export function likeness(mine: Topics, other: Topics): number {
  const own = mine.words.filter((w) => !PLAIN.has(w));
  const topics = mine.topics.filter((k) => other.topics.includes(k)), words = own.filter((w) => other.words.some((x) => alike(w, x)));
  const got = topics.reduce((n, k) => n + weigh(k), 0) + words.length;
  const all = mine.topics.reduce((n, k) => n + weigh(k), 0) + own.length;
  // One thing in common ("faucet"), or, in a question about no known thing, at least two of its words.
  const enough = topics.some((k) => weigh(k) === 3) || got >= 4 || (!mine.topics.length && words.length >= 2);
  return all && enough && got / all >= 0.4 ? got / all : 0;
}

export type Asked = { id: string; title: string; answers: number; solved: boolean } & Topics;
/** The closest ones first (then the solved, then more answers), every title once. */
export function similarTo(typed: string, list: Asked[], limit = 3): Asked[] {
  if (!enoughToCompare(typed)) return [];
  const mine = topicsOf(typed), seen = new Set<string>();
  return list.map((x) => ({ x, n: likeness(mine, x) })).filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n || Number(b.x.solved) - Number(a.x.solved) || b.x.answers - a.x.answers)
    .filter(({ x }) => { const k = norm(x.title); return !seen.has(k) && Boolean(seen.add(k)); }).slice(0, limit).map((r) => r.x);
}
