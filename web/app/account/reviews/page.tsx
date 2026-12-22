import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import CopyLink from '@/components/CopyLink';
import Stars from '@/components/Stars';
import { ratedSkills, reviewStars, SKILL_NAMES, starText } from '@/lib/reviews';
import { ReplyForm, ReportForm } from './ReviewTools';
import { STARS_MIN } from '@/lib/levels';

export const generateMetadata = titled('My reviews');
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function MyReviews() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr("My reviews")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/reviews');
  if (!me.pro) redirect('/account');
  const sb = await supabaseServer();
  const { data: outside } = await sb.from('outside_reviews').select('id, author_name, rating, job, body, job_year').eq('pro_id', me.id).order('created_at', { ascending: false });
  const { data: reviews } = await sb.from('reviews').select('*, review_replies(body, created_at)').eq('pro_id', me.id).order('created_at', { ascending: false });
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr("My account")}</Link> {tr("· Reviews")}</div><h1>{tr("Reviews about you")}</h1>
      <p className="mu sm">{tr("A review becomes public when you rate the client on the order page, or 14 days after the client wrote it. You can reply once, up to 600 characters. Honest negative reviews are never removed; a calm, short reply helps more than an argument.")}</p>
      <div className="card formcard" style={{ marginBottom: 16 }}>
        <b>📎 {tr('Worked for people before NovaFides? Ask them to confirm it')}</b>
        <span className="mu sm">{tr('Send this link to your past clients. Each one signs in with an email code, confirms the job and leaves a review. These reviews stand on a separate shelf “Work outside NovaFides” and do not change the rating, so a new profile is not empty.')}</span>
        <div className="chips" style={{ alignItems: 'center' }}><code className="sm" style={{ wordBreak: 'break-all' }}>novafides.pro/pro/{me.pro.slug}/confirm</code><CopyLink url={`/pro/${me.pro.slug}/confirm`} /></div>
        {(outside ?? []).length > 0 && <span className="sm">{tr('Confirmed so far')}: <b>{(outside ?? []).length}</b> · <Link href={`/pro/${me.pro.slug}#outside`}>{tr('See on my page')} →</Link></span>}
      </div>
      <div className="chips" style={{ marginBottom: 12 }}><Link className="btn ghost sm" href={`/pro/${me.pro.slug}/passport`}>🪪 {tr('Pro passport')} →</Link></div>
      {/* how the two figures on Today are counted (Today links here) */}
      <section id="how" className="card formcard rep-how" style={{ marginBottom: 16 }} aria-labelledby="how-h">
        <h2 id="how-h" className="rep-how-h">{tr('How your rating and reply time are counted')}</h2>
        <p className="sm" style={{ margin: 0 }}><b>★ {tr('Rating')}</b>: {tr('the average of the overall stars in your published reviews; clients see the stars once {n} reviews count. Honest reviews stay visible, negative ones too. Unusual patterns count less, and a moderator checks them: a client who praises one pro and gives two other pros 2 stars or less does not count; a client much harsher or kinder than everyone else across three or more pros counts 25%. A low review about a problem you resolved with the client counts 50%. Reviews of work outside NovaFides do not change it.', { n: STARS_MIN })}</p>
        <p className="sm" style={{ margin: 0 }}><b>💬 {tr('Reply time')}</b>: {tr('for each new client chat of the last 90 days, the time from the client’s first message to your first answer; the middle value is shown, from 3 chats on. Clients see it on your page as “Replies in about N minutes”.')}</p>
      </section>
      <div className="list">
        {(reviews ?? []).map((r: any) => {
          const avg = reviewStars(r);
          const reply = Array.isArray(r.review_replies) ? r.review_replies[0] : r.review_replies;
          const skills = ratedSkills(r);
          return (
            <div key={r.id} id={`r-${r.id}`} className="card formcard" style={{ scrollMarginTop: 90 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{r.author_name}</b><Stars n={avg} label={tr('{n} of 5 stars', { n: starText(avg) })} /></div>
              <div className="mu xs">{svcName(serviceById(r.service_id ?? ''), lang) || tr('Service')} · {dateLabel(r.created_at, lang)}{skills.length > 0 && ` · ${skills.map(([k, v]) => `${tr(SKILL_NAMES[k])} ${v}`).join(', ')}`}{r.updated_once && ` · ${tr('updated after the problem was solved')}`}{r.hidden && ` · ${tr('hidden by moderator')}`}</div>
              {Number(r.weight ?? 1) < 1 && <div className="rv-why">{tr('Counts {p}% in your rating', { p: Math.round(Number(r.weight) * 100) })}{r.weight_reason === 'resolved' ? ` — ${tr('the problem was resolved with you')}` : ` — ${tr('this author rates very differently from other clients; a moderator checks it')}`}</div>}
              {Number(r.helpful_count ?? 0) > 0 && <div className="mu xs">👍 {tr('{n} found this helpful', { n: r.helpful_count })}</div>}
              {r.body && <div>{r.body}</div>}
              {reply ? <div className="rv"><div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Your reply')} · {dateLabel(reply.created_at, lang)}</b>{reply.body}</div></div>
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
