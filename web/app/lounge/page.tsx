import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import ConfirmStep from '@/components/ConfirmStep';
import NoMessages from '@/components/NoMessages';
import OpenText from '@/components/OpenText';
import PhotoGrid from '@/components/PhotoGrid';
import PhotoPicker from '@/components/PhotoPicker';
import ReportLink from '@/components/ReportLink';
import RulesLine from '@/components/RulesLine';
import { ideaStatus, ideaVote, loungeDelete, loungeFound, loungePost, loungeReply } from '@/app/community/actions';
import { startChat } from '@/app/messages/actions';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { loungeFeed, loungeOne, loungeOpen } from '@/lib/community';
import { getLang, getT, titled } from '@/lib/i18n';
import { mayInvite } from '@/lib/job-invites';
import { closedToMe } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { dateLabel, pacificDayPlus, pacificToday, shortDay } from '@/lib/time';

export const generateMetadata = titled('Pro Lounge');
export const dynamic = 'force-dynamic';
const KINDS = { talk: 'Talk shop', help: 'Need a hand', handoff: 'Passing a job', idea: 'Ideas for the site' } as const;
const STATUS = { planned: 'Planned', done: 'Done', later: 'Later' } as const;

export default async function Lounge({ searchParams }: { searchParams: Promise<{ kind?: string; id?: string }> }) {
  const me = await getMe(); const tr = await getT(); const lang = await getLang();
  const { kind, id } = await searchParams;
  if (isLive() && !me) redirect(`/login?next=${encodeURIComponent(id ? `/lounge?id=${id}` : '/lounge')}`);
  const admin = me?.role === 'admin';
  const ok = !isLive() || me?.pro?.status === 'verified' || me?.role === 'admin';
  const [list, may] = ok ? await Promise.all([loungeFeed(kind, me?.id), me?.pro?.status === 'verified' ? mayInvite(me.id) : null]) : [[], null];
  // The one a notification or a report opens (?id=): on top when it is older than the newest ones shown here.
  const one = ok && id && !list.some((p) => p.id === id) ? await loungeOne(id, me?.id) : null; const posts = one ? [one, ...list] : list;
  // who takes no messages, and, of the pros who answered my own requests for a hand, who takes no invites
  const { chat: closed, mate: noInvite } = await closedToMe([...new Set(posts.flatMap((p) => [p.proId, ...(p.kind === 'help' && p.proId === me?.id ? p.replies.map((r) => r.proId) : [])]))]);
  const today = pacificToday();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('For verified pros only')}</div>
      <h2>{tr('Pro Lounge')}</h2>
      <p className="mu" style={{ maxWidth: '62ch' }}>{tr('Talk shop with other verified pros, ask for a hand on a big job, or pass a job you cannot take to a colleague you trust. Clients never see this page.')}</p>
      {kind === 'idea' && <p className="note">{tr('Tell us what to add or fix on NovaFides. Colleagues vote, the most wanted ideas go first, and the site owner answers each one.')}</p>}
      {!ok && <div className="card empty">{me?.pro ? tr('The Lounge opens once your profile is verified.') : <>{tr('The Lounge is for verified pros.')} <Link href="/join">{tr('Join as a pro')}</Link></>}</div>}
      {ok && <>
        {me?.pro && <ActionForm action={loungePost} className="card formcard lounge-form" style={{ marginBottom: 16 }} okText>
          <b>{tr('New post')}</b>
          <div className="chips">{(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k, i) => (
            <label key={k} className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="kind" value={k} defaultChecked={kind ? k === kind : i === 0} style={{ marginRight: 6 }} />{tr(KINDS[k])}</label>))}</div>
          {/* what California law says about these two, right at the choice (shown with it: .only-help, .only-handoff) */}
          <p className="note law sm only-help" style={{ margin: 0 }}>⚖️ {may === 'pending' && <>{tr('NovaFides is still checking your contractor license. The invite form opens after the check.')} </>}{tr(may === 'license' ? 'For contractor work: without a contractor license you may do small jobs only, and with no hired helper (California Business and Professions Code 7048). Offer the whole job under “Passing a job”, or ask for advice under “Talk shop”.'
            : 'If the whole job costs $1,000 or more or needs a building permit, a helper without a license may come only as your employee: under your direction and for wages through payroll, not as a subcontractor (California Business and Professions Code 7048, 7053, 7118).')}</p>
          <p className="note law sm only-handoff" style={{ margin: 0 }}>⚖️ {tr('Ask your client first. A job of $1,000 or more, or one that needs a permit, may go only to a pro with a contractor license.')}</p>
          <textarea className="inp" name="body" maxLength={1500} required style={{ minHeight: 80 }} placeholder={tr('E.g. “Panel upgrade in Belmont next Tuesday, need a second electrician for half a day.”')} />
          <OpenText say="No client names or addresses here. Agree on details in private messages." />
          <label className="f only-help">{tr('Which day? (optional)')}<input className="inp" type="date" name="need_on" min={today} max={pacificDayPlus(180)} style={{ width: 'auto', alignSelf: 'flex-start' }} /></label>
          <div className="chips">
            <select className="inp" name="trade" defaultValue="" style={{ width: 'auto' }} aria-label={tr('Trade')}><option value="">{tr('Any trade')}</option>
              {TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}</select>
            <select className="inp" name="city" defaultValue="" style={{ width: 'auto' }} aria-label={tr('City')}><option value="">{tr('City (optional)')}</option>
              {CITIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
          </div>
          <PhotoPicker name="l_photo" prefix="lounge" max={4} label={tr('Add photos')} closed />
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Post')}</button>
        </ActionForm>}
        <div className="chips" style={{ marginBottom: 14 }}>
          <Link className="chip" aria-current={(!kind) ? 'true' : undefined} href="/lounge">{tr('All')}</Link>
          {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => <Link key={k} className="chip" aria-current={(kind === k) ? 'true' : undefined} href={`/lounge?kind=${k}`}>{tr(KINDS[k])}</Link>)}
        </div>
        <div className="list">
          {ok && id && !posts.some((p) => p.id === id) && <p className="note sm" role="status" style={{ margin: 0 }}>{tr('This post is no longer here: it was deleted or removed.')}</p>}
          {posts.map((p) => (
            <article key={p.id} id={p.id} className="card lpost" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className={`kind ${p.kind}`}>{tr(KINDS[p.kind])}{p.trade ? ` · ${tr(TRADES[p.trade as Trade].name)}` : ''}{p.city ? ` · ${p.city}` : ''}{p.needOn && ` · 🗓 ${shortDay(p.needOn, lang)}`}{p.ideaStatus && <b className={`idea-st ${p.ideaStatus}`}> · {tr(STATUS[p.ideaStatus])}</b>}</span>
              <span>{p.slug ? <Link href={`/${p.slug}`}><b>{p.name}</b></Link> : <b>{p.name}</b>} <span className="mu xs">· {dateLabel(p.createdAt, lang)}{p.proId !== me?.id && <> · <ReportLink what="lounge" id={p.id} tr={tr} admin={admin} /></>}</span></span>
              {!loungeOpen(p) && <span><span className={`badge ${p.foundAt ? 'ok' : 'n'}`}>{p.foundAt ? `✓ ${tr(p.kind === 'handoff' ? 'Already passed' : 'Already found')}` : tr('The day has passed')}</span></span>}
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.body}</p>
              <PhotoGrid photos={p.photos} tr={tr} />
              <div className="chips">
                {p.kind === 'idea' && (me?.pro
                  ? <form action={ideaVote}><input type="hidden" name="id" value={p.id} />{p.voted && <input type="hidden" name="off" value="1" />}<button className="btn ghost sm vote" aria-pressed={p.voted}>▲ {tr('I want this too')} · <b>{p.votes}</b></button></form>
                  : <span className="chip">▲ <b>{p.votes}</b></span>)}
                {p.kind === 'idea' && me?.role === 'admin' && (['planned', 'done', 'later'] as const).map((s) => (
                  <form key={s} action={ideaStatus}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value={p.ideaStatus === s ? '' : s} /><button className="btn ghost sm" aria-pressed={p.ideaStatus === s}>{tr(STATUS[s])}</button></form>))}
                {p.slug && p.proId !== me?.id && (closed.has(p.proId) ? <NoMessages tr={tr} /> : <form action={startChat} data-nav><input type="hidden" name="pro" value={p.slug} /><button className="btn ghost sm">{tr('Message {name}', { name: p.name.split(' ')[0] })}</button></form>)}
                {p.proId === me?.id && ['help', 'handoff'].includes(p.kind) && <form action={loungeFound}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="found" value={p.foundAt ? '0' : '1'} />
                  <button className="btn ghost sm">{p.foundAt ? tr('Still looking') : `✓ ${tr(p.kind === 'handoff' ? 'Already passed' : 'Already found')}`}</button></form>}
                {p.proId === me?.id && <ConfirmStep action={loungeDelete} fields={{ id: p.id }} label={tr('Delete')} ask={tr('Delete this post?')} note={tr('The replies go too. This cannot be undone.')} yes={tr('Yes, delete')} className="btn ghost sm" />}
              </div>
              <div className="lreplies">
                {p.replies.map((r, i) => (
                  <div key={r.id} id={`r-${r.id}`} className="cmt"><span>{r.slug ? <Link href={`/${r.slug}`}><b>{r.name}</b></Link> : <b>{r.name}</b>} <span style={{ whiteSpace: 'pre-wrap' }}>{r.body}</span></span>
                    <span className="mu2 xs">{dateLabel(r.createdAt, lang)}{r.proId === me?.id && <> · <ConfirmStep action={loungeDelete} fields={{ reply: String(r.id) }} label={tr('Delete')} ask={tr('Delete this reply?')} yes={tr('Yes, delete')} className="linkbtn" /></>}
                      {/* my own request for a hand: whoever answered can be invited right here, with the day and the words filled in */}
                      {p.kind === 'help' && p.proId === me?.id && may === 'yes' && r.proId !== me?.id && r.slug && loungeOpen(p) && p.replies.findIndex((x) => x.proId === r.proId) === i && !noInvite.has(r.proId) && <> · <Link href={`/friends/invite?to=${r.slug}&post=${p.id}`}>🗓 {tr('Invite to this job')}</Link></>}
                      {r.proId !== me?.id && <> · <ReportLink what="reply" id={r.id} tr={tr} admin={admin} /></>}</span></div>
                ))}
                {me?.pro && <ActionForm action={loungeReply} className="cmt-form"><input type="hidden" name="post" value={p.id} />
                  <input className="inp" name="body" maxLength={1000} required placeholder={tr('Reply…')} aria-label={tr('Reply…')} /><button className="btn ghost sm">{tr('Send')}</button><OpenText quiet /></ActionForm>}
              </div>
            </article>
          ))}
          {isLive() && !posts.length && <div className="card empty">{tr('Nothing here yet. Start the conversation.')}</div>}
        </div>
        <RulesLine tr={tr} />
      </>}
    </div></section>
  );
}
