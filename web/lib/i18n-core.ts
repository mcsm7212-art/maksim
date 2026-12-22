// Translations for server code: both dictionaries are loaded. The English text is the key;
// missing translations fall back to English. Client components use components/I18n.tsx instead.
import { ES, RU } from './i18n-dict';
import { tFrom, type Lang, type T } from './i18n-base';

export * from './i18n-base';

const EN: Record<string, string> = {};
export function makeT(lang: Lang): T {
  return tFrom(lang === 'es' ? ES : lang === 'ru' ? RU : EN, lang);
}
