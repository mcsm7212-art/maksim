// Language helpers with no dictionary inside, safe to use in code that runs on the visitor's phone.
// The English text is the key; missing translations fall back to English.
import type { Service } from './catalog';

export type Lang = 'en' | 'es' | 'ru';
export const LANGS: { code: Lang; label: string }[] = [{ code: 'en', label: 'EN' }, { code: 'es', label: 'ES' }, { code: 'ru', label: 'RU' }];
export const isLang = (x: unknown): x is Lang => x === 'en' || x === 'es' || x === 'ru';
export type T = (s: string, v?: Record<string, string | number>) => string;

/** A translate function over one language's dictionary ({} for English). */
export function tFrom(d: Record<string, string>): T {
  return (s, v) => {
    let r = d[s] ?? s;
    if (v) for (const [k, x] of Object.entries(v)) r = r.split(`{${k}}`).join(String(x));
    return r;
  };
}
/** Service name in the chosen language (Russian from the catalog, Spanish from data/services-es.json). */
export const svcName = (s: Pick<Service, 'name' | 'ru' | 'es'> | undefined, lang: Lang) => (!s ? '' : lang === 'ru' && s.ru ? s.ru : lang === 'es' && s.es ? s.es : s.name);
export const groupName = (s: Pick<Service, 'group' | 'groupRu' | 'groupEs'>, lang: Lang) => (lang === 'ru' ? s.groupRu : lang === 'es' ? s.groupEs : s.group);
/** "2 years of experience" with the right word form: Russian has three (1 год, 2 года, 5 лет). */
export function yearsWord(n: number, lang: Lang): string {
  if (lang === 'ru') { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'год опыта' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'года опыта' : 'лет опыта'; }
  if (lang === 'es') return n === 1 ? 'año de experiencia' : 'años de experiencia';
  return n === 1 ? 'year of experience' : 'years of experience';
}
