// Handing an email to the mail service (Resend), for app/api/notify. No Next.js imports, so a plain node test can run
// it with a stand-in for fetch (tests/unit/notify-send.test.mts).
import { createHash } from 'node:crypto';

/**
 * The key the mail service uses to drop the same email sent twice: made from the numbers of its notes (in any order),
 * never from its words or its address. Each note belongs to one person, so the numbers name the person too, and an
 * email sent again after the person changed their address keeps its key (Codex Part 6 review 16). The database sends an
 * email again only as it was, with the same notes (0080), so it goes with the same key. The service keeps a key for a
 * day and does not keep the key of a request that failed; one it took returns its first answer, or a 409 when the
 * words or the address changed meanwhile: the email went out then (Codex Part 6 review 14).
 */
export function mailKey(ids: unknown): string | null {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 50);
  if (!list.length) return null;
  const set = [...new Set(list)].sort((a, b) => a - b);
  return `nf-${createHash('sha256').update(JSON.stringify(['notes', set])).digest('hex').slice(0, 48)}`;
}

/** The subject of an email: the whole note when it is short, else the whole sentences of it that fit, else its words up to
 *  the limit and "…". Never half a word, never two lines. */
export function mailSubject(text: string, max = 140): string {
  const s = text.replace(/\s+/g, ' ').trim(); if (s.length <= max) return s;
  // a sentence ends before a capital letter, a number or an opening quote; one of a few letters is a name ("Ken T."), not a sentence
  const end = [...s.matchAll(/[.!?…]["”»)]*(?=\s[\p{Lu}\d"“«¿¡(])/gu)].map((m) => m.index + m[0].length).filter((n) => n >= 25 && n <= max).pop();
  if (end) return s.slice(0, end);
  const cut = s.slice(0, max - 1), at = cut.lastIndexOf(' ');
  return `${(at > 0 ? cut.slice(0, at) : cut).replace(/[\s,;:–—-]+$/, '')}…`;
}

/** What the site answers the database: 200 the email went out (now or before, under this key); 502 the mail service
 *  refused it or was down (the database sends it again); 504 no answer from the mail service (it may have gone out,
 *  so it is not sent again). */
export type Delivery = { status: 200 | 502 | 504; already?: boolean; detail?: number };

const errName = async (r: Response) => ((await r.clone().json().catch(() => null)) as { name?: unknown } | null)?.name;

export async function deliver(mail: object, key: string | null, apiKey: string, f: typeof fetch = fetch, budgetMs = 8000): Promise<Delivery> {
  // one wait for both tries together: the database waits 15 seconds for the site's answer (0080)
  const signal = AbortSignal.timeout(budgetMs);
  const send = (withKey: boolean) => f('https://api.resend.com/emails', {
    method: 'POST', body: JSON.stringify(mail), signal,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...(withKey && key ? { 'Idempotency-Key': key } : {}) },
  }).catch(() => null);
  let r = await send(true);
  // A key the mail service does not take (it should take this one): the email goes without it, once. Without a key
  // the service cannot drop a second copy, so an unclear answer (none, or the service's own error) is not sent again:
  // it may have gone out (Codex Part 6 review 15). A clear refusal (a 4xx: too many emails at once, a wrong field) sent
  // nothing, so the database may send it again (Codex Part 6 review 16).
  if (r && r.status === 400 && key && (await errName(r)) === 'invalid_idempotency_key') {
    r = await send(false);
    if (r && r.ok) return { status: 200 };
    return r && r.status >= 400 && r.status < 500 ? { status: 502, detail: r.status } : { status: 504, detail: r?.status };
  }
  if (r && r.status === 409 && key) {
    const name = await errName(r);
    // this key was used before with other words: the service keeps only a key whose email it took, so it went out
    if (name === 'invalid_idempotent_request') return { status: 200, already: true };
    // the first request with this key is still being handled: sent again later with the same key, it gets that answer
    if (name === 'concurrent_idempotent_requests') return { status: 502, detail: 409 };
  }
  // No answer from the mail service (it timed out or the line broke), or its own gateway gave up waiting for it (504, or
  // 524 behind Cloudflare): the email may have gone out, so the database does not send it again (as an email with no
  // answer at all, 0080: a second copy is worse than a late one) (Codex Part 6 review 13). An answer with an error (the
  // service refused it or was down) is 502, and the database sends it again (Codex Part 6 review 11).
  if (!r || r.status === 504 || r.status === 524) return { status: 504, detail: r?.status };
  if (!r.ok) return { status: 502, detail: r.status };
  return { status: 200 };
}
