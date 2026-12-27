import type { Lang, T } from './i18n-base';

/** The site's own words that stand where a name would be (an account closed, a person without a name). They are read in the
 *  reader's language; a person's own name stays as written. */
const OURS = new Set(['Former client', 'NovaFides member']);
/** The same inside a sentence that was made for a name: Spanish adds "un", Russian puts the word after a preposition into its
 *  form ("от участника NovaFides"). `text` is the finished sentence, `name` what stood in the database. */
export const nameInText = (name: string, tr: T, lang: Lang): string => { if (!OURS.has(name) || lang === 'en') return name; const x = tr(name); return `${lang === 'es' ? 'un ' : ''}${x.charAt(0).toLocaleLowerCase(lang)}${x.slice(1)}`; };
const RU: [RegExp, string, string][] = [[/(^|[\s(])(от|у|для) /, 'участника', 'бывшего клиента'], [/(^|[\s(])(с|со) /, 'участником', 'бывшим клиентом'], [/(^|[\s(])(к) /, 'участнику', 'бывшему клиенту']];
export const nameForms = (text: string, lang: Lang): string => {
  if (lang === 'ru') text = text.replace(/(^|[\s(])(с|от|у|к) клиент(?:ом|а|у) (?=участник NovaFides|бывший клиент)/gi, '$1$2 '); // («с клиентом {b}»: "client" once is enough)
  if (lang === 'ru') for (const [re, one, two] of RU) text = text.replace(new RegExp(`${re.source}(участник(?= NovaFides)|бывший клиент)`, 'gi'), (_, a, b, w) => `${a}${b} ${/^у/i.test(w) ? one : two}`);
  return text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
};
/** The first name, for lines that call people by it ("Ken is waiting for your reply"); the site's own words stay whole. '' = no name. */
export const firstShown = (name: string | null | undefined, tr: T, /** the name stands inside a sentence */ lang?: Lang): string => { const n = (name ?? '').trim(); return OURS.has(n) ? (lang ? nameInText(n, tr, lang) : tr(n)) : n.split(/\s+/)[0]; };
export const shownName = (name: string | null | undefined, tr: T, none = 'NovaFides member'): string => { const n = (name ?? '').trim() || none; return OURS.has(n) || n === none ? tr(n) : n; };
