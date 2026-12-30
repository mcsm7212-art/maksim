/* eslint-disable @typescript-eslint/no-explicit-any */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import LawBox from '@/components/LawBox';
import ActionForm from '@/components/ActionForm';
import ConfirmStep from '@/components/ConfirmStep';
import DropKept from '@/components/DropKept';
import { getMe } from '@/lib/auth';
import { callName } from '@/lib/display-name';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-core';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { visitEndMs } from '@/lib/visit-length';
import { inviteById, inviteEnd, invitePlace, inviteState, inviteWhen } from '@/lib/job-invites';
import { LICENSE_COLS, licenseOf } from '@/lib/license-of';
import { asFriend, closedToMe, FRIEND_COLS } from '@/lib/social';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { inlineSlot, slotLabel, todayWords } from '@/lib/time';
import { ChatButton } from '../../FriendsTab';
import Person from '../../Person';
import { answerInvite, closeInvite } from '../actions';
import AnswerButtons from '../AnswerButtons';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('Job invite', { robots: { index: false } });
export const dynamic = 'force-dynamic';
/** An address without its street, as address_area writes it: "San Mateo, CA 94401", "San Mateo", "CA 94401". */
const AREA = /^(?:[^\d,]+(?:, CA(?: \d{5})?)?|CA(?: \d{5})?)$/;

/** One invite, for the two of them: what the job is, the colleague's "Yes" or "Can't make it", and after a "Yes" the
 *  address and the phone for the day. */
export default async function InviteView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back={`/friends/job/${encodeURIComponent((await params).id)}`} />;
  const { id } = await params; const sp = await searchParams;
  if (!isLive()) redirect('/friends');
  const me = await getMe(); if (!me) redirect(`/login?next=/friends/job/${id}`);
  const tr = await getT(); const lang = await getLang(); const sb = await supabaseServer();
  const page = `/friends/job/${id}`, unread = await notesTo(sb, me.id, page); // the notes that lead here: read once the invite has been shown
  const v = await inviteById(id); if (!v) { await notesSeen(sb, page, unread); notFound(); }
  const mine = v.fromId === me.id; const other = mine ? v.toId : v.fromId;
  const from = new Date(v.startsAt), end = inviteEnd(v);
  const asked = v.status === 'asked' && from.getTime() > Date.now(), agreed = v.status === 'yes', ahead = end.getTime() > Date.now() && !v.overAt;
  const [p, place, visits, busy, job] = await Promise.all([
    sb.from('pros').select(FRIEND_COLS).eq('id', other).maybeSingle().then((r) => read<any>(r)),
    invitePlace(id),
    // What I have at that time already: my visits (each as long as it takes, 0104; one said to last days began up to two weeks ago),
    // and times taken in my own calendar.
    !mine && asked ? sb.from('bookings').select('id, status, starts_at, hours, ' + JOB_NAME_COLS).eq('pro_id', me.id).in('status', ['requested', 'confirmed', 'on_the_way', 'in_progress'])
      .gt('starts_at', new Date(from.getTime() - 15 * 864e5).toISOString()).lt('starts_at', end.toISOString()).order('starts_at').limit(100).then((r) => read<any[] | null>(r)) : null,
    !mine && asked ? sb.from('pro_busy').select('starts_at, ends_at').eq('pro_id', me.id).lt('starts_at', end.toISOString()).gt('ends_at', from.toISOString()).order('starts_at').limit(5).then((r) => read<any[] | null>(r)) : null,
    mine && v.bookingId ? sb.from('bookings').select('id, status, pro_id, starts_at, ' + JOB_NAME_COLS).eq('id', v.bookingId).maybeSingle().then((r) => read<any>(r)) : null,
  ]);
  const f = p ? asFriend(p as any, 'friend') : null; const name = f?.name ?? ''; const first = name ? callName(name) : tr('A colleague');
  const st = inviteState(v, mine, name, tr); const noChat = (await closedToMe([other])).chat.has(other);
  // a helper without a license reads what the law allows them (their own or their company's license: pro_license_no)
  const lic = mine || read(await sb.rpc('pro_license_no', { p: me.id })) ? 'ok' : licenseOf(read(await sb.from('pros').select(LICENSE_COLS).eq('id', me.id).maybeSingle())).state;
  await notesSeen(sb, page, unread);
  // the visit this was for can still get a helper: it stands, and it is mine
  const staff = !v.bookingId || Boolean(job && (job as any).pro_id === me.id && ['confirmed', 'on_the_way', 'in_progress'].includes((job as any).status));
  const clock = (iso: string) => slotLabel(iso, tr)[1];
  const nameOf = (b: any) => jobName(b ?? {}, lang, tr('Estimate visit'));
  const phone = place?.phone ?? ''; const tel = phone.replace(/[^\d+]/g, '');
  const clash = [...((visits ?? []) as any[]).filter((b) => visitEndMs(b.starts_at, b.hours) > from.getTime()).map((b) => `${clock(b.starts_at)} · ${nameOf(b)}`), ...((busy ?? []) as any[]).map((b) => `${clock(b.starts_at)}–${clock(b.ends_at)} · ${tr('busy')}`)];
  const note = v.status === 'yes' || v.status === 'no' ? v.answerNote : ''; const byMe = v.closedBy === me.id;
  // Two hours before the job the database tells the one who asked that there is no answer yet (invites_silent, 0103).
  const soon = asked && from.getTime() - Date.now() < 2 * 36e5;
  // A visit that moved shows only its area until its pro confirms the new time (0102): it is no place to drive to yet, also after the "Yes" to the new time.
  const since = Date.parse(v.askedAt) > Date.parse(v.createdAt), anew = v.moved && since; // asked about the new time, and since then
  const area = Boolean(v.bookingId && place?.address && (asked || agreed) && ahead && (mine ? (job as any)?.status === 'requested' : (v.moved || since) && AREA.test(place.address)));
  const knew = v.status === 'cancelled' || v.wasYes; // (a note goes only to who had said yes)
  // Who hears that a promised helper does not come (close_invite, 0103): the other one of the two, and the client of the visit.
  const told = `${tr('They get a notification at once.')}${v.bookingId && from.getTime() > Date.now() ? ` ${tr('The client of the visit is told too.')}` : ''}`;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 640 }}>
      <div className="eyebrow"><Link href="/friends?tab=friends#jobs">{tr('My pro friends')}</Link></div>
      <h1 className="pt" style={{ marginBottom: 6 }}>{!f ? tr(mine ? 'You invited a colleague' : 'A colleague invites you') : mine ? tr('Your invite to {name}', { name: first }) : tr('{name} invites you to a job', { name: first })}</h1>
      {['no', 'withdrawn', 'cancelled'].includes(v.status) && <DropKept id={v.id} />}
      {sp.sent && asked && mine && <p className="okmsg sm" role="status">✓ {tr('Sent. You get a notification when {name} answers.', { name: first })}</p>}
      <div className="card formcard">
        <span><span className={`badge ${st.tone}`}>{st.text}</span></span>
        {v.moved && asked && <p className="note sm" style={{ margin: 0 }}>🗓 {tr(mine ? 'The visit moved, so {name} is asked about the new time.' : 'The visit moved. This is the new time: can you still come?', { name: first })}</p>}
        {agreed && v.overAt && end.getTime() > Date.now() && <p className="note sm" style={{ margin: 0 }}>{tr(mine ? 'The visit is done before the planned end, so this job is over for both of you.' : 'The visit is done before the planned end, so the rest of this time is free in your calendar again.')}</p>}
        {v.closedWhy && <p className="note sm" style={{ margin: 0 }}>{tr(v.closedWhy === 'done'
          ? !mine ? 'The work was done before this time, so you do not need to come.' : knew ? 'The visit was done before this time, so this invite is closed. Your colleague knows that they do not need to come.'
            : 'The visit was done before this time, so this invite is closed. Your colleague had not answered it and got no note.'
          : v.closedWhy === 'stopped'
          ? !mine ? 'NovaFides stopped the page of the pro who invited you, so you do not need to come.' : knew ? 'NovaFides stopped your page, so this invite is closed. Your colleague knows that they do not need to come.'
            : 'NovaFides stopped your page, so this invite is closed. Your colleague had not answered it and got no note.'
          : v.closedWhy === 'company'
          ? !mine ? 'NovaFides stopped the page of the company of the pro who invited you, so you do not need to come.' : knew ? 'NovaFides stopped the page of your company, so this invite is closed. Your colleague knows that they do not need to come.'
            : 'NovaFides stopped the page of your company, so this invite is closed. Your colleague had not answered it and got no note.'
          : mine ? knew ? 'You had no confirmed contractor license any more, and without one nobody may work for you: that is why this invite is closed. Your colleague knows.'
            : 'You had no confirmed contractor license any more, and without one nobody may work for you: that is why this invite is closed. Your colleague had not answered it and got no note.' : 'The pro who invited you had no confirmed contractor license any more, and without one nobody may work for them. You do not need to come.')}</p>}
        {f && <Person f={f} tr={tr}>
          <ChatButton f={f} closed={noChat} tr={tr} />
          {mine && (asked || agreed) && f.phone && <a className="btn ghost sm" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`} aria-label={`${tr('Call')}: ${name}, ${f.phone}`}>📞 {tr('Call')}</a>}
          {agreed && tel && !mine && <a className="btn ghost sm" href={`tel:${tel}`}>📞 {tr('Call')} <span className="num">{phone}</span></a>}
        </Person>}
        <dl className="inv-facts">
          <div><dt>{tr('When')}</dt><dd><b>{todayWords(lang, from)}</b><br />{clock(v.startsAt)}–{clock(end.toISOString())} <span className="mu sm">({nForm(v.hours, lang, FORMS.hours)})</span></dd></div>
          <div><dt>{tr('Where')}</dt><dd>{place?.address ? <>{place.address}{area ? <><br /><span className="mu xs">{tr(mine ? 'The street comes when you confirm the new time of the visit.' : 'The street comes when {name} confirms the new time.', { name: first })}</span></>
            : <> <a className="xs" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.address)}`} target="_blank" rel="noopener noreferrer">🗺 {tr('Directions')}</a></>}</> : v.city}
            {!place && asked && <><br /><span className="mu xs">{tr(v.bookingId && (v.moved || since) ? 'You see the phone after you say yes, and the address once {name} has confirmed the new time.' : 'You see the address and the phone after you say yes.', { name: first })}</span></>}</dd></div>
          <div><dt>{tr('What to do')}</dt><dd lang={textLang(v.task)} style={{ whiteSpace: 'pre-wrap' }}>{v.task}</dd></div>
          <div><dt>{tr('Pay')}</dt><dd>{v.pay}</dd></div>
          {mine && job && <div><dt>{tr('Your visit')}</dt><dd><Link href={`/orders/${v.bookingId}`}>{nameOf(job)}</Link>{(job as any).status === 'cancelled' && <> · {tr('the visit was cancelled')}</>}</dd></div>}
          {mine && phone && <div><dt>{tr('Your phone for that day')}</dt><dd>{phone}</dd></div>}
          {note && <div><dt>{tr(mine ? 'They wrote' : 'You wrote')}</dt><dd lang={textLang(note)} style={{ whiteSpace: 'pre-wrap' }}>{tr('“{q}”', { q: note })}</dd></div>}
          {v.closeNote && <div><dt>{tr(byMe ? 'You wrote' : 'They wrote')}</dt><dd lang={textLang(v.closeNote)} style={{ whiteSpace: 'pre-wrap' }}>{tr('“{q}”', { q: v.closeNote })}</dd></div>}
        </dl>

        {!mine && asked && <>
          {clash.length > 0 && <div className="note sm" role="status" style={{ margin: 0 }}>⚠ {tr('You already have something at that time')}: {clash.join('; ')}</div>}
          {lic !== 'ok' && <LawBox word={tr('What the law says')} text={tr(lic === 'pending'
            ? 'NovaFides is still checking your contractor license. You may take this job as a subcontractor only if the license is active at CSLB (California Business and Professions Code 7118).'
            : 'You have no active contractor license. If the whole job costs $1,000 or more or needs a building permit, you may come only as {name}’s employee, not as a subcontractor.', { name: first })}
            more={lic === 'pending' ? undefined : tr('An employee works under the direction of the pro who invited them and gets wages through payroll (California Business and Professions Code 7048, 7053, 7118). If you have your own business, ask CSLB or a lawyer first.')} />}
          <ActionForm action={answerInvite} draft={`invite_${v.id}`} className="list" style={{ gap: 10 }} keep>
            <input type="hidden" name="id" value={v.id} /><input type="hidden" name="seen" value={v.startsAt} />
            {/* (a text box: in a one-line field the Enter key would press the first button, "Yes") */}
            <label className="f">{tr('A few words (optional)')}<textarea className="inp" name="words" maxLength={300} style={{ minHeight: 56 }} placeholder={tr('E.g. “I can come at 9, not at 8”')} /></label>
            <AnswerButtons />
          </ActionForm>
          <span className="mu xs">{tr('After a “Yes” the job stands in your calendar and clients cannot book you for that time.')}{v.bookingId && ` ${tr('The client of the visit gets your name.')}`}</span>
        </>}
        {!mine && agreed && ahead && <>
          <span className="mu sm">✓ {tr(area ? 'The job is in your calendar, and clients cannot book you for that time.' : 'The job is in your calendar, and clients cannot book you for that time. The address closes 3 days after the job.')}</span>
          <ConfirmStep act={closeInvite} fields={{ id: v.id, seen: v.startsAt, was: v.status }} label={tr('I can’t come after all')} ask={tr('Tell {name} that you can’t come?', { name: first })} note={told} words={tr('Why (optional)')} draft={`invite_off_${v.id}`} yes={tr('Yes, tell them')} className="btn ghost sm" />
        </>}
        {mine && asked && <>
          {soon ? <p className="note sm" role="status" style={{ margin: 0 }}>⏰ {tr(f?.phone ? 'The job starts in less than 2 hours, and {name} has not answered. Call them, or take the invite back and invite somebody else.'
              : 'The job starts in less than 2 hours, and {name} has not answered. Write to them, or take the invite back and invite somebody else.', { name: first })}</p>
            : <span className="mu sm">{tr(anew ? 'The new time was sent {time}. No answer yet.' : 'Sent {time}. No answer yet.', { time: inlineSlot(v.askedAt, tr, lang) })}</span>}
          <ConfirmStep act={closeInvite} fields={{ id: v.id, seen: v.startsAt, was: v.status }} label={tr('Take the invite back')} ask={tr('Take the invite back?')} note={v.wasYes ? `${tr('{name} had said yes before the visit moved.', { name: first })} ${told}` : tr('{name} can no longer answer it and gets no notification.', { name: first })} yes={tr('Yes, take it back')} className="btn ghost sm" />
        </>}
        {mine && agreed && ahead && <>
          <span className="mu sm">✓ {tr(v.bookingId ? 'The client of this visit knows who comes with you.' : 'The job is in both calendars. Tell your client that a helper comes with you.')}</span>
          <ConfirmStep act={closeInvite} fields={{ id: v.id, seen: v.startsAt, was: v.status }} label={tr('Call off the job')} ask={tr('Call off the job with {name}?', { name: first })} note={told} words={tr('Why (optional)')} draft={`invite_off_${v.id}`} yes={tr('Yes, call it off')} className="btn ghost sm" />
        </>}
        {mine && !asked && !agreed && ahead && staff && !v.closedWhy && <div className="chips"><Link className="btn sm" href={`/friends/invite?again=${v.id}`}>{tr('Invite somebody else')}</Link></div>}
        {!mine && v.status === 'cancelled' && !byMe && ahead && <span className="mu sm">{tr('This time is free in your calendar again.')}</span>}
      </div>
    </div></section>
  );
}
