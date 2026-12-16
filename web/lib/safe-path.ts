/**
 * A path on this site to return to (after sign-in, a language switch…). Anything else gives the fallback:
 * other sites, "//x", and also "/\x" or paths with tabs or line breaks, which browsers and the URL parser
 * turn into "//x" (another site).
 */
export function safePath(n: string | null | undefined, fallback = '/account'): string {
  if (!n || !n.startsWith('/') || n.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(n)) return fallback;
  try {
    const u = new URL(n, 'https://same.invalid');
    return u.origin === 'https://same.invalid' ? u.pathname + u.search + u.hash : fallback;
  } catch { return fallback; }
}
