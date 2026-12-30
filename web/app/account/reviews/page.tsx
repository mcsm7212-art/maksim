import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { getLang, getT, titled } from '@/lib/i18n';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import CopyLink from '@/components/CopyLink';
import InPlace from '@/components/InPlace';
import MoreLink from '@/components/MoreLink';
import Stars from '@/components/Stars';
import { cut, howMany, moreHref } from '@/lib/more';
import { read } from '@/lib/read';
import { HIDDEN_WHY, ratedSkills, reviewStars, SKILL_NAMES, starText } from '@/lib/reviews';
import { shownName } from '@/lib/shown-name';
import { ReplyForm, ReportForm, ToReview } from './ReviewTools';
import { STARS_MIN } from '@/lib/levels';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('My reviews');
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function MyReviews({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/reviews" />;
  const tr = await getT(); const lang = await getLang(); const n = howMany((await searchParams).n);
  if (!isLive()) return <section className="sec pad"><div className="in"><h1>{tr("My reviews")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account/reviews');
  if (!me.pro) redirect('/account');
  const sb = await supabaseServer();
  const [past, about] = await Promise.all([
    sb.from('outside_reviews').select('id', { count: 'exact', head: true }).eq('pro_id', me.id),
    sb.from('reviews').select(`*, booking:bookings(${JOB_NAME_COLS}), review_replies(body, created_at, office_name)`).eq('pro_id', me.id).order('created_at', { ascending: false }).order('id').limit(n + 1),
  ]);
  read(past); const outside = past.count ?? 0; const { list: reviews, more } = cut((read(about) ?? []) as any[], n);
  // What became of my reports: one that is open, or the last answer.
  const mine = new Map<string, any>(); if (reviews.length) for (const x of (read(await sb.from('review_reports').select('review_id, status, answer, created_at, decided_at').eq('reporter_id', me.id).in('review_id', reviews.map((r) => r.id)).order('id')) ?? []) as any[]) mine.set(x.review_id, x);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/account">{tr("My account")}</Link> {tr("· Reviews")}</div><h1>{tr("Reviews about you")}</h1>
      <p className="mu sm">{tr("A review becomes public when you rate the client on the order page, or 14 days after the client wrote it. You can reply once, up to 600 characters. Honest negative reviews are never removed; a calm, short reply helps more than an argument.")}</p>
      <details className="rep-ask" style={{ marginTop: 10 }}><summary className="btn ghost sm">{tr('A review seems unfair? What you can do')}</summary>
      <p className="mu sm">{tr('If a review breaks the rules (it is not about your job, has a threat, insults or private data, or comes from a competitor), press “Report review”. A moderator looks at it, and you read the answer here, under the review, and in Notifications.')} <Link href="/rules#reviews">{tr('Rules for reviews')}</Link></p>
      <p className="mu sm">{tr('If the client reported a problem on the order and the NovaFides team has answered it, the client can change the review once.')}</p></details>
      <ToReview />
      <div className="list" id="records" style={{ marginTop: 18 }}>
        {reviews.map((r) => {
          const avg = reviewStars(r);
          const reply = Array.isArray(r.review_replies) ? r.review_replies[0] : r.review_replies;
          const skills = ratedSkills(r); const rep = mine.get(r.id), said = rep?.answer && <><br /><span className="rep-text" lang={textLang(rep.answer)}>{tr('“{q}”', { q: rep.answer })}</span></>;
          return (
            <div key={r.id} id={`r-${r.id}`} className="card formcard" style={{ scrollMarginTop: 90 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{shownName(r.author_name, tr)}</b><Stars n={avg} label={tr('{n} of 5 stars', { n: starText(avg) })} /></div>
              <div className="mu xs">{jobName(r.booking ?? r, lang, tr('Job by agreement'))} · {dateLabel(r.created_at, lang)}{skills.length > 0 && ` · ${skills.map(([k, v]) => `${tr(SKILL_NAMES[k])}\u00a0${v}`).join(', ')}`}{r.updated_once && ` · ${tr('updated after the problem was solved')}`}</div>
              {r.hidden && <p className="note sm" style={{ margin: 0 }}>{r.hidden_reason ? tr('A moderator hid this review: {why}. Clients do not see it, and it does not count in your rating.', { why: tr(HIDDEN_WHY[r.hidden_reason] ?? HIDDEN_WHY.other) }) : tr('A moderator hid this review. Clients do not see it, and it does not count in your rating.')}{said}</p>}
              {!r.hidden && Number(r.weight ?? 1) < 1 && <div className="rv-why">{tr('Counts {p}% in your rating', { p: Math.round(Number(r.weight) * 100) })}{r.weight_reason === 'resolved' ? ` — ${tr('the problem was resolved with you')}` : ` — ${tr('this author rates very differently from other clients; a moderator checks it')}`}</div>}
              {Number(r.helpful_count ?? 0) > 0 && <div className="mu xs">👍 {tr('{n} found this helpful', { n: r.helpful_count })}</div>}
              {r.body && <div lang={textLang(r.body)}>{r.body}</div>}
              {reply ? <InPlace id={`reply-${r.id}`} className="rv"><div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{reply.office_name ? tr('Reply from the office of {company}', { company: reply.office_name }) : tr('Your reply')} · {dateLabel(reply.created_at, lang)}</b><span lang={textLang(reply.body)}>{reply.body}</span></div></InPlace>
                : !r.hidden && <ReplyForm review={r.id} words={r.body} waitUntil={avg < 3 ? new Date(new Date(r.created_at).getTime() + 36e5).toISOString() : null} />}
              {!r.hidden && rep && rep.status !== 'open' && <p className="note sm" style={{ margin: 0 }}>{tr('Your report was looked at on {date}: the review stays.', { date: dateLabel(rep.decided_at ?? rep.created_at, lang) })}{said}</p>}
              {!r.hidden && (rep?.status === 'open' ? <InPlace id={`report-${r.id}`} className="note sm">{tr('Being checked by a moderator since {date}, after your report. The review stays up meanwhile.', { date: dateLabel(rep.created_at, lang) })}{said}</InPlace> : <ReportForm review={r.id} />)}
            </div>
          );
        })}
        {!reviews.length && <div className="card empty">{tr("No published reviews yet.")} {tr('Clients write them after a finished job they confirmed.')}</div>}
      </div>
      <MoreLink href={moreHref('/account/reviews', {}, n)} more={more} n={reviews.length} />
      <div className="card formcard" id="past" style={{ margin: '28px 0 16px', scrollMarginTop: 90 }}>
        <b>📎 {tr('Worked for people before NovaFides? Ask them to confirm it')}</b>
        <span className="mu sm">{tr('Send this link to your past clients. Each one signs in with an email code, confirms the job and leaves a review. These reviews stand on a separate shelf “Work outside NovaFides” and do not change the rating, so a new profile is not empty.')}</span>
        <div className="chips" style={{ alignItems: 'center' }}><code className="sm" style={{ wordBreak: 'break-all' }}>novafides.pro/pro/{me.pro.slug}/confirm</code><CopyLink url={`/pro/${me.pro.slug}/confirm`} /></div>
        {outside > 0 && <span className="sm">{tr('Confirmed so far')}: <b>{outside}</b> · <Link href={`/pro/${me.pro.slug}#outside`}>{tr('See on my page')} →</Link></span>}
      </div>
      <div className="chips" style={{ marginBottom: 12 }}><Link className="btn ghost sm" href={`/pro/${me.pro.slug}/passport`}>🪪 {tr('Pro passport')} →</Link></div>
      {/* how the two figures on Today are counted (Today links here) */}
      <section id="how" className="card formcard rep-how" style={{ marginBottom: 16 }} aria-labelledby="how-h">
        <h2 id="how-h" className="rep-how-h">{tr('How your rating and reply time are counted')}</h2>
        <p className="sm" style={{ margin: 0 }}><b>★ {tr('Rating')}</b>: {tr('the average of the overall stars in your published reviews; clients see the stars once {n} reviews count. Honest reviews stay visible, negative ones too. Unusual patterns count less, and a moderator checks them: a client who praises one pro and gives two other pros 2 stars or less does not count; a client much harsher or kinder than everyone else across three or more pros counts 25%. A low review about a problem you resolved with the client counts 50%. Reviews of work outside NovaFides do not change it.', { n: STARS_MIN })}</p>
        <p className="sm" style={{ margin: 0 }}><b>💬 {tr('Reply time')}</b>: {tr('for each new client chat of the last 90 days, the time from the client’s first message to your first answer; the middle value is shown, from 3 chats on. Clients see it on your page with the words “typical response”.')}</p>
      </section>
    </div></section>
  );
}
