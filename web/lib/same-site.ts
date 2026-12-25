/** A POST that came from the site's own pages (a server action checks this by itself, a route handler does not). */
export function sameSite(h: Headers): boolean {
  const origin = h.get('origin'), host = h.get('x-forwarded-host') ?? h.get('host');
  try { return Boolean(origin && host && new URL(origin).host === host); } catch { return false; }
}
