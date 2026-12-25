import type { T } from './i18n-base';

/** The site's own words that stand where a name would be (an account closed, a person without a name). They are read in the
 *  reader's language; a person's own name stays as written. */
const OURS = new Set(['Former client', 'NovaFides member']);
export const shownName = (name: string | null | undefined, tr: T, none = 'NovaFides member'): string => { const n = (name ?? '').trim() || none; return OURS.has(n) || n === none ? tr(n) : n; };
