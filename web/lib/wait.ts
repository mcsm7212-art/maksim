import type { T } from './i18n-base';

/** How long something has waited, short: "20 min", "3 h", "2 d" (whole units, rounded down; at least 1 min). The number and its
 *  unit stay on one line. */
export function waitFor(iso: string, tr: T, now: number = Date.now()): string {
  const m = Math.max(1, Math.floor((now - new Date(iso).getTime()) / 60000));
  return (m < 60 ? tr('{n} min', { n: m }) : m < 1440 ? tr('{n} h', { n: Math.floor(m / 60) }) : tr('{n} d', { n: Math.floor(m / 1440) })).replace(/ /g, '\u00a0');
}
