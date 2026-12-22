'use client';
import { createContext, use, useContext } from 'react';
import { tFrom, type Lang, type T } from '@/lib/i18n-base';

type Dict = Record<string, string>;
const EN: Dict = {};
// Each language's dictionary is a separate download: an English visitor's phone gets none,
// a Spanish or Russian one gets only its own. Once loaded it is kept for the whole visit.
const got: Partial<Record<Lang, Dict>> = { en: EN };
const wait: Partial<Record<Lang, Promise<Dict>>> = {};
function load(lang: Lang): Promise<Dict> {
  return (wait[lang] ??= (lang === 'es' ? import('@/lib/i18n-es') : import('@/lib/i18n-ru')).then((m) => (got[lang] = m.default)));
}

type Value = { lang: Lang; t: T };
const Ctx = createContext<Value>({ lang: 'en', t: tFrom(EN) });
// One value per language, made once: the provider uses no other hooks, so waiting for the
// dictionary (use) can never change the order of hooks between the first and later draws.
const values: Partial<Record<Lang, Value>> = {};
export function I18nProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  // Wait for the dictionary before drawing, so the text matches what the server sent.
  const dict = got[lang] ?? use(load(lang));
  const value = (values[lang] ??= { lang, t: tFrom(dict, lang) });
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useLang() { return useContext(Ctx).lang; }
export function useT() { return useContext(Ctx).t; }
