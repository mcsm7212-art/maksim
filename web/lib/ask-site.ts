/**
 * A small question of a form to the site, beside its send. Server actions stand in one line, so one that gets no answer on a
 * weak phone line would hold the send up behind it: these are plain requests, given up after `ms`. `null`: no answer. (`URLSearchParams`: a form, which goes on its way also when the page is closed.)
 */
export async function askSite<T>(path: string, body?: unknown, ms = 8000): Promise<T | null> {
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), ms);
  try {
    const r = await fetch(path, { signal: stop.signal, cache: 'no-store', ...(body === undefined ? {} : body instanceof URLSearchParams ? { method: 'POST', headers: { accept: 'application/json' }, body, keepalive: true }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; } finally { clearTimeout(late); }
}
/** What is odd about a place (app/api/place-say); undefined: no answer, so what stands on the page stays. */
export async function askPlace(city: string, zip: string): Promise<string | null | undefined> {
  const r = await askSite<{ say: string | null }>(`/api/place-say?${new URLSearchParams({ city, zip })}`); return r ? r.say : undefined;
}
