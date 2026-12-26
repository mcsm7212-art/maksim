import { timingSafeEqual } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { isLang, makeT } from '@/lib/i18n-core';
import { noteText } from '@/lib/notes';
import { noteHref } from '@/lib/notes-seen';
import { deliver, mailKey, mailSubject } from '@/lib/notify-send';
import { SITE } from '@/lib/seo';

export const runtime = 'nodejs';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
// A page of this site only (no other host, no "//" address).
const safeLink = (l: unknown) => (typeof l === 'string' && /^\/(?!\/)[A-Za-z0-9/_#?=&.-]*$/.test(l) ? noteHref(l) : '/account');

/**
 * The database calls this address when a notification that deserves an email appears.
 * Only a caller who knows the shared secret is accepted. The email is written in the person's language
 * and says how to turn emails off.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.NOTIFY_SECRET ?? ''; const got = req.headers.get('x-notify-secret') ?? '';
  if (!secret || got.length !== secret.length || !timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  let b: { to?: string; name?: string; lang?: string; body?: string; link?: string; items?: unknown; more?: unknown; ids?: unknown };
  try { b = await req.json(); } catch { return NextResponse.json({ error: 'bad request' }, { status: 400 }); }
  const to = String(b.to ?? '').trim(); const raw = String(b.body ?? '').slice(0, 1000); // a refusal alone holds 500 letters of words from NovaFides
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !raw) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const lang = isLang(b.lang) ? b.lang : 'en'; const tr = makeT(lang);
  // The summary after quiet hours (0080): several notes in one email, each with its own page.
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20)
    .map((i: { body?: unknown; link?: unknown }) => ({ text: noteText(String(i?.body ?? '').slice(0, 1000), tr, lang), link: safeLink(i?.link) }))
    .filter((i) => i.text);
  const more = Math.max(0, Math.min(10000, Math.floor(Number(b.more) || 0)));
  const many = items.length > 1;
  const link = many ? '/account/notifications' : safeLink(b.link);
  const text = many ? tr('Updates on NovaFides: {n}', { n: items.length + more }) : noteText(raw, tr, lang);
  const first = String(b.name ?? '').trim().split(/\s+/)[0]?.slice(0, 40) ?? '';
  const hello = first ? tr('Hello, {name}!', { name: first }) : tr('Hello!');
  const open = tr('Open on NovaFides'); const url = `${SITE}${link}`;
  const foot = tr('You get this email because you have an account on NovaFides. To turn these emails off, open My account and switch off “Email notifications”.');
  const quiet = tr('While your quiet hours were on:'); const rest = more ? tr('And more on the site: {n}', { n: more }) : '';
  const listText = many ? `\n\n${quiet}\n${items.map((i) => `• ${i.text}\n  ${SITE}${i.link}`).join('\n')}${rest ? `\n${rest}` : ''}` : '';
  const listHtml = many ? `<p>${esc(quiet)}</p><ul style="padding-left:20px">${items.map((i) => `<li style="margin:6px 0"><a href="${esc(SITE + i.link)}" style="color:#1c1917">${esc(i.text)}</a></li>`).join('')}</ul>${rest ? `<p>${esc(rest)}</p>` : ''}` : '';
  const mail = {
    from: 'NovaFides <notify@novafides.pro>', to: [to], subject: mailSubject(text),
    text: `${hello}\n\n${text}${listText}\n\n${open}: ${url}\n\n—\n${foot}\n${SITE}/account`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1c1917;max-width:520px">
<p>${esc(hello)}</p><p style="font-size:18px"><b>${esc(text)}</b></p>${listHtml}
<p><a href="${esc(url)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#B57A50;color:#ffffff;text-decoration:none;font-weight:bold">${esc(open)}</a></p>
<p style="font-size:12px;color:#78716c;border-top:1px solid #e7e5e4;padding-top:12px">${esc(foot)} <a href="${SITE}/account" style="color:#78716c">${SITE.replace(/^https?:\/\//, '')}/account</a></p></div>`,
  };
  // The same email sent again (the database sends an email again, as it was, when the mail service answered with an
  // error) goes with the same key, made from the numbers of its notes: an email the mail service took although its
  // answer said otherwise is then not delivered twice, also after the person changed their address (Codex Part 6
  // reviews 13, 14, 16).
  const idem = mailKey(b.ids);
  // Test mode: show what would be sent, send nothing.
  if (process.env.NOVAFIDES_TEST_MAIL === 'fake') return NextResponse.json({ ok: true, fake: true, mail, key: idem });
  const key = process.env.RESEND_API_KEY;
  if (!key) return NextResponse.json({ error: 'email is not set up' }, { status: 503 });
  const d = await deliver(mail, idem, key);
  if (d.status === 504) return NextResponse.json({ error: 'no answer from the mail service', status: d.detail }, { status: 504 });
  if (d.status === 502) return NextResponse.json({ error: 'send failed', status: d.detail }, { status: 502 });
  if (d.already) return NextResponse.json({ ok: true, already: true });
  return NextResponse.json({ ok: true });
}
