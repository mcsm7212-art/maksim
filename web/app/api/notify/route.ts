import { timingSafeEqual } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { isLang, makeT } from '@/lib/i18n-core';
import { noteText } from '@/lib/notes';
import { SITE } from '@/lib/seo';

export const runtime = 'nodejs';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/**
 * The database calls this address when a notification that deserves an email appears.
 * Only a caller who knows the shared secret is accepted. The email is written in the person's language
 * and says how to turn emails off.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.NOTIFY_SECRET ?? ''; const got = req.headers.get('x-notify-secret') ?? '';
  if (!secret || got.length !== secret.length || !timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  let b: { to?: string; name?: string; lang?: string; body?: string; link?: string };
  try { b = await req.json(); } catch { return NextResponse.json({ error: 'bad request' }, { status: 400 }); }
  const to = String(b.to ?? '').trim(); const raw = String(b.body ?? '').slice(0, 500);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !raw) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const link = /^\/[A-Za-z0-9/_#?=&.-]*$/.test(String(b.link ?? '')) ? String(b.link) : '/account';
  const lang = isLang(b.lang) ? b.lang : 'en'; const tr = makeT(lang);
  const text = noteText(raw, tr, lang); const first = String(b.name ?? '').trim().split(/\s+/)[0]?.slice(0, 40) ?? '';
  const hello = first ? tr('Hello, {name}!', { name: first }) : tr('Hello!');
  const open = tr('Open on NovaFides'); const url = `${SITE}${link}`;
  const foot = tr('You get this email because you have an account on NovaFides. To turn these emails off, open My account and switch off “Email notifications”.');
  const mail = {
    from: 'NovaFides <notify@novafides.pro>', to: [to], subject: text.slice(0, 140),
    text: `${hello}\n\n${text}\n\n${open}: ${url}\n\n—\n${foot}\n${SITE}/account`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1c1917;max-width:520px">
<p>${esc(hello)}</p><p style="font-size:18px"><b>${esc(text)}</b></p>
<p><a href="${esc(url)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#B57A50;color:#ffffff;text-decoration:none;font-weight:bold">${esc(open)}</a></p>
<p style="font-size:12px;color:#78716c;border-top:1px solid #e7e5e4;padding-top:12px">${esc(foot)} <a href="${SITE}/account" style="color:#78716c">${SITE.replace(/^https?:\/\//, '')}/account</a></p></div>`,
  };
  // Test mode: show what would be sent, send nothing.
  if (process.env.NOVAFIDES_TEST_MAIL === 'fake') return NextResponse.json({ ok: true, fake: true, mail });
  const key = process.env.RESEND_API_KEY;
  if (!key) return NextResponse.json({ error: 'email is not set up' }, { status: 503 });
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(mail), signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!r || !r.ok) return NextResponse.json({ error: 'send failed', status: r?.status ?? 0 }, { status: 502 });
  return NextResponse.json({ ok: true });
}
