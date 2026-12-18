import 'server-only';
import { cookies } from 'next/headers';

export type Theme = 'dark' | 'light';
export type ThemeChoice = Theme | 'system';
/**
 * Site colour theme. The visitor picks light, dark or system (cookie "theme"); with no choice yet the site follows the
 * device, like "system" (owner's choice, 18 Dec 2026). For "system" the browser stores what the device currently uses in
 * cookie "theme_sys" (set by a tiny script before the page paints). Until that cookie exists, dark is assumed.
 */
export async function getTheme(): Promise<Theme> {
  const c = await cookies(); const v = c.get('theme')?.value;
  if (v === 'light' || v === 'dark') return v;
  return c.get('theme_sys')?.value === 'light' ? 'light' : 'dark';
}
export async function getThemeChoice(): Promise<ThemeChoice> {
  const v = (await cookies()).get('theme')?.value;
  return v === 'light' || v === 'dark' ? v : 'system';
}
