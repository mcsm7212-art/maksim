import { FORMS, nWord, type Lang, type T } from './i18n-base';

/** How long a pro usually takes to answer (minutes, two days at most) as a number and its unit: "25 min", "1.5 h" (Russian "1,5 ч"),
 *  "2 days". Every page that says it takes the words from here, so the same pro never answers "in 95 min" on one and "in 2 h" on another. */
export function replyParts(m: number, tr: T, lang: Lang): [string, string] {
  if (m < 60) return [String(Math.max(1, Math.round(m))), tr('min')];
  const h = Math.round(m / 30) / 2; // to the nearest half
  if (h < 24) return [lang === 'ru' ? String(h).replace('.', ',') : String(h), tr('h')];
  const d = Math.max(1, Math.round(m / 1440));
  return [String(d), nWord(d, lang, FORMS.days)];
}
export const replyTime = (m: number, tr: T, lang: Lang): string => replyParts(m, tr, lang).join('\u00a0');
