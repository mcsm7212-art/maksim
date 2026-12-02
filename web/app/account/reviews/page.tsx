import { getLang, getT } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import CopyLink from '@/components/CopyLink';
import { ReplyForm, ReportForm } from './ReviewTools';

export const metadata = { title: 'My reviews' };
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function MyReviews() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr("My reviews")}</h2><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/reviews');
  if (!me.pro) redirect('/account');
  const sb = await supabaseServer();
  const { data: outside } = await sb.from('outside_reviews').select('id, author_name, rating, job, body, job_year').eq('pro_id', me.id).order('created_at', { ascending: false });
  const { data: reviews } = await sb.from('reviews').select('*, review_replies(body, created_at)').eq('pro_id', me.id).order('created_at', { ascending: false });
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr("My account")}</Link> {tr("· Reviews")}</div><h2>{tr("Reviews about you")}</h2>
      <p className="mu sm">{tr("A review appears after you rate the client too, or 14 days after the job. You can reply once, up to 600 characters. Honest negative reviews are never removed; a calm, short reply helps more than an argument.")}</p>
      <div className="card formcard" style={{ marginBottom: 16 }}>
        <b>📎 {tr('Worked for people before NovaFides? Ask them to confirm it')}</b>
        <span className="mu sm">{tr('Send this link to your past clients. Each one signs in with an email code, confirms the job and leaves a review. These reviews stand on a separate shelf “Work outside NovaFides” and do not change the rating, so a new profile is not empty.')}</span>
        <div className="chips" style={{ alignItems: 'center' }}><code className="sm" style={{ wordBreak: 'break-all' }}>novafides.pro/pro/{me.pro.slug}/confirm</code><CopyLink url={`/pro/${me.pro.slug}/confirm`} /></div>
        {(outside ?? []).length > 0 && <span className="sm">{tr('Confirmed so far')}: <b>{(outside ?? []).length}</b> · <Link href={`/pro/${me.pro.slug}#outside`}>{tr('See on my page')} →</Link></span>}
      </div>
      <div className="chips" style={{ marginBottom: 12 }}><Link className="btn ghost sm" href={`/pro/${me.pro.slug}/passport`}>🪪 {tr('Pro passport')} →</Link></div>
      <div className="list">
        {(reviews ?? []).map((r: any) => {
          const avg = (r.punctuality + r.workmanship + r.cleanliness + r.communication + r.pricing) / 5;
          const reply = Array.isArray(r.review_replies) ? r.review_replies[0] : r.review_replies;
          return (
            <div key={r.id} className="card formcard">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{r.author_name}</b><span className="stars">{'★'.repeat(Math.round(avg))}<span className="mu2">{'★'.repeat(5 - Math.round(avg))}</span></span></div>
              <div className="mu xs">{svcName(serviceById(r.service_id ?? ''), lang) || tr('Service')} · {dateLabel(r.created_at, lang)} · {tr('Punctuality')} {r.punctuality}, {tr('Workmanship')} {r.workmanship}, {tr('Cleanliness')} {r.cleanliness}, {tr('Communication')} {r.communication}, {tr('Pricing transparency')} {r.pricing}{r.hidden && ` · ${tr('hidden by moderator')}`}</div>
              {Number(r.weight ?? 1) < 1 && <div className="rv-why">{tr('Counts {p}% in your rating', { p: Math.round(Number(r.weight) * 100) })}{r.weight_reason === 'resolved' ? ` — ${tr('the problem was resolved with you')}` : ` — ${tr('this author rates very differently from other clients; a moderator checks it')}`}</div>}
              {Number(r.helpful_count ?? 0) > 0 && <div className="mu xs">👍 {tr('{n} found this helpful', { n: r.helpful_count })}</div>}
              {r.body && <div>{r.body}</div>}
              {reply ? <div className="rv"><div className="reply">{reply.body}</div></div>
                : <ReplyForm review={r.id} waitUntil={avg < 3 ? new Date(new Date(r.created_at).getTime() + 36e5).toISOString() : null} />}
              {!r.hidden && <ReportForm review={r.id} />}
            </div>
          );
        })}
        {!(reviews ?? []).length && <div className="card empty">{tr("No published reviews yet.")}</div>}
      </div>
    </div></section>
  );
}
