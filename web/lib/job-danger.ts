// What a chosen job and the quick answers tell of danger without a word typed: a gas leak, an outlet that sparks, a burst pipe.
// Small on purpose: it comes with the first page. The client's own words are read by lib/danger.ts.
export type Danger = 'gas' | 'elec' | 'flood';
/** The most serious of several: what to do first is said once. */
export const worst = (...all: (Danger | null | undefined)[]): Danger | null => (['gas', 'elec', 'flood'] as const).find((k) => all.includes(k)) ?? null;
/** Jobs of the site's list that are an emergency by their name: their pages say first what to do, whoever opens them. */
export const JOB_DANGER: Record<string, Danger | undefined> = { 'gas-leak-detection-and-repair': 'gas', 'sparking-outlet-or-burning-smell': 'elec', 'burst-pipe-emergency': 'flood' };
/** The answers of lib/svc-questions.ts that tell of danger, as a request holds them: "question answer". A "No" is no alarm. */
const SAYS: Record<string, Danger | undefined> = {
  'Do you smell gas right now? Yes: leave the house, call 911 first, then PG&E 1-800-743-5000': 'gas', 'Do you smell gas right now? No, only sometimes': 'gas',
  'Any sparks or heat? Yes': 'elec', 'Any burning smell? Yes': 'elec', 'Is it happening right now? Yes: turn off the breaker': 'elec', 'Is the outlet warm or dark? Yes': 'elec',
  'Is it overflowing? Yes': 'flood',
};
/** The client said that the water is shut off: "close the main valve now" comes too late then. */
export const isDry = (answers: string[]) => answers.some((l) => l.trim() === 'Is the water shut off? Yes');
/** The danger of the chosen job and of the quick answers ("question answer", a line each). */
export function jobDanger(job: string | null | undefined, answers: string[] = []): Danger | null {
  const d = worst(JOB_DANGER[job ?? ''], ...answers.map((l) => SAYS[l.trim()]));
  return d === 'flood' && isDry(answers) ? null : d;
}
