/* eslint-disable @typescript-eslint/no-explicit-any */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import AddressInput from '@/components/AddressInput';
import OpenText from '@/components/OpenText';
import Press from '@/components/Press';
import { openChat } from '@/app/messages/actions';
import { getMe } from '@/lib/auth';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { callName } from '@/lib/display-name';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-core';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { inviteById, invitePlace, invitesOfVisit, inviteState, mayInvite } from '@/lib/job-invites';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { asFriend, closedToMe, FRIEND_COLS, myFriends, type Friend } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, clockText, pacificDayPlus, pacificParts, pacificToday, slotLabel } from '@/lib/time';
import { visitEndMs } from '@/lib/visit-length';
import { sendInvite } from '../job/actions';
import Person from '../Person';
import WhoPicker, { LawNote, type WhoGroup } from './WhoPicker';

export const generateMetadata = titled('Invite a colleague to a job', { robots: { index: false } });
export const dynamic = 'force-dynamic';
const HOURS = [1, 2, 3, 4, 6, 8];
const uuid = (s?: string) => (s && /^[0-9a-f-]{36}$/.test(s) ? s : null);
/** What a line of the list and the note of the law say about a colleague's license. */
const licWord = (f: Friend) => (f.license ? `CSLB #${f.license}` : f.state === 'pending' ? 'License not checked yet' : f.state === 'expired' ? 'License expired' : 'no license');
const licState = (f: Friend) => (f.license ? 'ok' : f.state === 'pending' ? 'pending' : 'none');

/** Ask a colleague to help on a job: who, day and time, how long, what to do, the pay. Opened from a friend's row, a pro's
 *  page, a chat, one's own visit (?job=), one's request in the Lounge (?post=) or an earlier invite (?again=). */
export default async function InvitePage({ searchParams }: { searchParams: Promise<{ to?: string; job?: string; post?: string; again?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/friends/invite" />;
  const tr = await getT(); const lang = await getLang(); const sp = await searchParams;
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Invite a colleague to a job')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const query = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === 'string') as [string, string][]).toString();
  const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(`/friends/invite${query ? `?${query}` : ''}`)}`);
  if (!me.pro) redirect('/join/pro');
  const sb = await supabaseServer(); const checked = me.pro.status === 'verified';
  const slug = typeof sp.to === 'string' && /^[\w-]{1,80}$/.test(sp.to) ? sp.to : null;
  const [may, all, target, self, prev] = await Promise.all([mayInvite(me.id), myFriends(),
    slug ? sb.from('pros').select(FRIEND_COLS).eq('slug', slug).maybeSingle().then((r) => read<any>(r)) : null,
    sb.from('pros').select('public_phone').eq('id', me.id).maybeSingle().then(read),
    uuid(sp.again) ? inviteById(sp.again!) : null]);
  const to = target && !target.is_demo && target.id !== me.id ? asFriend(target, 'outgoing') : null;
  const head = <><div className="eyebrow"><Link href="/friends?tab=friends">{tr('My pro friends')}</Link></div>
    <h1 className="pt" style={{ marginBottom: 6 }}>{tr('Invite a colleague to a job')}</h1></>;
  const chat = to && <Press action={openChat} nav><input type="hidden" name="pro" value={to.slug} /><button className="btn ghost sm">💬 {tr('Message {name}', { name: callName(to.name) })}</button></Press>;
  const page = (body: React.ReactNode) => <section className="sec pad"><div className="in" style={{ maxWidth: 640 }}>{head}{body}</div></section>;

  if (!checked) return page(<div className="card empty">{tr('Job invites open once your profile is checked.')}</div>);
  // Who may not hire: what the law says, and what one can do instead.
  if (may === 'license' || may === 'pending') return page(<div className="card formcard" id="law">
    <p style={{ margin: 0 }}>⚖️ {tr(may === 'pending' ? 'NovaFides is still checking your contractor license. The invite form opens after the check.'
      : 'For contractor work: without a contractor license you may do small jobs only, under $1,000 in all, with no building permit and no hired helper (California Business and Professions Code 7048). That is why there is no invite form here.')}</p>
    <b>{tr('What you can do')}</b>
    <ul className="law-ways">
      <li>{tr('Pass the job to a colleague: open the chat with the client and press “Cannot take it? Pass the job to a colleague”. The client is asked first.')} <Link href="/messages">{tr('Messages')} →</Link></li>
      <li>{tr('Offer it to all pros in the Lounge, under “Passing a job”.')} <Link href="/lounge?kind=handoff&new=1">{tr('Pro Lounge')} →</Link></li>
      <li>{tr('Ask for advice in a chat.')}</li>
      <li>{tr('Help others: a pro with a license can invite you to a job.')}</li>
    </ul>
    {chat && <div className="chips">{chat}</div>}
  </div>);
  if (may === 'office') {
    const co = me.pro.company_id ? read(await sb.from('companies').select('slug, name').eq('id', me.pro.company_id).maybeSingle()) : null;
    return page(<div className="card formcard">
      <p style={{ margin: 0 }}>{tr('You work for a company, so its office decides who comes to its jobs. Write to the office what help you need and when.')}</p>
      <div className="chips">{co?.slug && <Press action={openChat} nav><input type="hidden" name="company" value={co.slug} /><button className="btn sm">💬 {tr('Write to the office')}</button></Press>}{chat}</div>
    </div>);
  }

  const keep = (o: Record<string, string | null>) => { const q = new URLSearchParams(query); for (const [k, v] of Object.entries(o)) { if (v) q.set(k, v); else q.delete(k); } return `/friends/invite${q.size ? `?${q}` : ''}`; };
  // The pro this was opened for: the form never picks somebody else silently, it says why not this one.
  const notThis = (why: string) => page(<div className="card formcard">{to && <Person f={to} tr={tr} />}
    <p className="mu sm" style={{ margin: 0 }}>{why}</p><div className="chips"><Link className="btn sm" href={keep({ to: null })}>{tr('Pick somebody else')}</Link></div></div>);
  if (sp.to && !to) return notThis(tr('This pro cannot be invited: the page is closed, or it is your own.'));
  if (to && !to.checked) return notThis(tr('NovaFides has not checked this profile yet. You can invite {name} to a job after the check.', { name: callName(to.name) }));

  // What the form starts with: my visit, my request in the Lounge, or an earlier invite.
  const today = pacificToday(); const old = prev && prev.fromId === me.id ? prev : null; const asked = uuid(sp.job) ?? old?.bookingId ?? null;
  // My own confirmed visits (a company's visits are its office's to staff).
  const own = () => sb.from('bookings').select('id, starts_at, hours, address, client_name, ' + JOB_NAME_COLS).eq('pro_id', me.id).is('company_id', null).in('status', ['confirmed', 'on_the_way', 'in_progress']);
  const now = pacificParts(new Date());
  const [rows, one, post, prof] = await Promise.all([
    own().gt('starts_at', new Date(Date.now() - 6 * 36e5).toISOString()).order('starts_at').limit(30).then((r) => read<any[] | null>(r)),
    // the visit this was opened from is read by itself: neither a long list nor a visit that began this morning hides it
    asked ? own().eq('id', asked).gte('starts_at', atPacific(now.y, now.m, now.d, 0).toISOString()).maybeSingle().then((r) => read<any>(r)) : null,
    uuid(sp.post) ? sb.from('lounge_posts').select('body, city, need_on').eq('id', sp.post!).eq('pro_id', me.id).maybeSingle().then(read) : null,
    sb.from('profiles').select('phone').eq('id', me.id).maybeSingle().then(read),
  ]);
  // why nobody can be asked for the visit this was opened from: only what is so
  const shut = asked && !one ? read<any>(await sb.from('bookings').select('status, company_id, starts_at').eq('id', asked).eq('pro_id', me.id).maybeSingle()) : null;
  const shutWhy = !shut ? 'This visit is not in your list any more.' : shut.status === 'cancelled' ? 'This visit was cancelled.' : shut.status === 'done' ? 'This visit is finished.'
    : shut.company_id ? 'The office of your company decides who comes to this visit.' : ['needs_time', 'requested', 'assigning'].includes(shut.status) ? 'This visit is not confirmed yet.' : 'The day of this visit has passed.';
  const asVisit = (b: any) => ({ id: b.id as string, at: b.starts_at as string, hours: b.hours as number | null, address: String(b.address ?? ''), name: jobName(b, lang, tr('Estimate visit')),
    client: b.client_name ? shownName(String(b.client_name), tr) : '' });
  const visits = (rows ?? []).map(asVisit), visit = one ? asVisit(one) : null;
  const place = old && !visit ? await invitePlace(old.id) : null;
  // help for a visit is for the day of the visit (0097); the time of an earlier invite is kept when it still fits; for a
  // visit that has begun, the next half hour
  const from = old && new Date(old.startsAt) > new Date() ? new Date(old.startsAt) : null; const dayOf = (iso: string) => pacificToday(new Date(iso));
  const soon = new Date(Math.ceil((Date.now() + 6e4) / 18e5) * 18e5);
  const start = !visit ? from : from && dayOf(old!.startsAt) === dayOf(visit.at) ? from : new Date(visit.at) <= new Date() && dayOf(soon.toISOString()) === dayOf(visit.at) ? soon : new Date(visit.at);
  const at = start ? pacificParts(start) : null; const day = at ? pacificToday(start!) : post?.need_on && post.need_on >= today ? String(post.need_on) : '';
  const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const time = at ? hhmm(at.h, at.min) : '08:00';
  const times = Array.from({ length: 34 }, (_, i) => hhmm(5 + Math.floor(i / 2), (i % 2) * 30)); if (!times.includes(time)) times.push(time);
  // as long as the visit itself: what is left of it once it has begun, one working day of a job of several days
  const hours = old?.hours ?? (!visit ? 4 : (visit.hours ?? 0) > 12 ? 8 : Math.max(1, Math.ceil((visitEndMs(visit.at, visit.hours) - start!.getTime()) / 36e5)));
  const phone = place?.phone || self?.public_phone || prof?.phone || '';

  // Whom I can ask: my friends and Pros I need, except those who take no messages from other pros.
  const helpers = read<any[] | null>(await sb.from('pro_helpers').select(`helper:pros!pro_helpers_helper_id_fkey(${FRIEND_COLS})`).eq('pro_id', me.id).limit(200));
  const friends = all.filter((f) => f.kind === 'friend' && f.checked);
  const need = (helpers ?? []).map((h) => h.helper).filter((p) => p?.status === 'verified' && !p.is_demo && !friends.some((f) => f.id === p.id)).map((p) => asFriend(p, 'outgoing'));
  const { mate: closed } = await closedToMe([...friends, ...need, ...(to ? [to] : [])].map((f) => f.id));
  // who said no to this very job is named as such: they are still in the list, for another day
  const saidNo = (x: { status: string; closedBy: string | null; toId: string }) => x.status === 'no' || (x.status === 'cancelled' && x.closedBy === x.toId);
  const nos = new Set((visit ? await invitesOfVisit(visit.id) : []).filter(saidNo).map((x) => x.toId)); if (old && saidNo(old)) nos.add(old.toId);
  const no = old && saidNo(old) ? old.toId : null, noName = no ? [...all, ...need].find((f) => f.id === no)?.name ?? '' : '';
  const line = (f: Friend): WhoGroup['people'][number] => ({ id: f.id, name: f.name, state: licState(f), about: `${tr(tradeLabel({ trade: f.trade as Trade, customTrade: f.customTrade }))} · ${tr(licWord(f))}${nos.has(f.id) ? ` · ${tr('said no to this job')}` : ''}` });
  const groups: WhoGroup[] = [{ label: tr('Friends'), people: friends.filter((f) => !closed.has(f.id)).map(line) }, { label: tr('Pros I need'), people: need.filter((f) => !closed.has(f.id)).map(line) }];
  const when = (iso: string) => slotLabel(iso, tr).join(' · ');

  if (to && closed.has(to.id)) return notThis(`🔕 ${tr('This pro does not take messages or invites from other pros right now.')}`);
  if (!to && !groups.some((g) => g.people.length)) return page(<div className="card empty">{tr('Add a pro to your friends or to Pros I need first. Then you can invite them to a job.')}
    <div className="chips" style={{ marginTop: 10 }}><Link className="btn sm" href="/friends?tab=friends#find">{tr('Find a pro')}</Link><Link className="btn ghost sm" href="/lounge?kind=help&new=1">{tr('Ask all pros in the Lounge')}</Link></div></div>);

  return page(<>
    <p className="mu sm" style={{ marginTop: 0 }}>{tr('They answer “Yes” or “Can’t make it”. After a “Yes” the job stands in both calendars, and they see the address and your phone.')}</p>
    {no && !to && <p className="mu sm">{inviteState(old!, true, noName, tr).text}. {tr('Pick somebody else, or another day for the same colleague.')}</p>}
    {asked && !visit && <p className="note sm">{tr(shutWhy)} {tr('So nobody can be invited to it now. You can fill in the day and the address of another job yourself.')}</p>}
    <ActionForm action={sendInvite} draft={`helper_${[visit?.id ?? old?.id ?? uuid(sp.post), to && `to_${to.id}`].filter(Boolean).join('_')}`} className="card formcard" keep>
      {to ? <><input type="hidden" name="who" value={to.id} />
          <Person f={to} tr={tr}><Link className="xs" href={keep({ to: null })}>{tr('Pick somebody else')}</Link></Person>
          <LawNote name={callName(to.name)} state={licState(to)} /></>
        : <><WhoPicker groups={groups} />
          <span className="mu xs">{tr('Nobody here fits?')} <Link className="tap" href="/friends?tab=friends#find">{tr('Find a pro')}</Link> · <Link className="tap" href="/lounge?kind=help&new=1">{tr('Ask all pros in the Lounge')}</Link></span></>}

      {visit ? <div className="note sm" style={{ margin: 0 }}><input type="hidden" name="visit" value={visit.id} />
          {tr('For your visit')}: <Link href={`/orders/${visit.id}`}><b>{visit.name}</b></Link> · {when(visit.at)}{visit.client && ` · ${visit.client}`}<br />
          <span className="mu xs">{tr('The day and the address come from the visit. Its client gets a note with your helper’s name after the “Yes”.')}</span> <Link className="xs" href={keep({ job: null, again: null })}>{tr('It is another job')}</Link></div>
        : visits.length > 0 && <details className="notes-box"><summary className="sm">🗓 <u>{tr('Is it for one of your visits?')}</u></summary>
          <div className="chips" style={{ marginTop: 8 }}>{visits.slice(0, 6).map((v) => <Link key={v.id} className="chip" href={keep({ job: v.id, again: null })}>{when(v.at)} · {v.name}</Link>)}</div></details>}

      <div className="inv-when">{/* (a visit picked here brings its own time and length: the visit is part of the keys) */}
        {visit ? <div className="f">{tr('Day')}<b className="inv-day">{slotLabel(visit.at, tr)[0]}</b><input type="hidden" name="day" value={day} /></div>
          : <label className="f">{tr('Day')}<input className="inp" type="date" name="day" required min={today} max={pacificDayPlus(180)} defaultValue={day} /></label>}
        <label className="f">{tr('Start time')}<select key={`${visit?.id}${time}`} className="inp" name="at" defaultValue={time}>{times.sort().map((x) => <option key={x} value={x}>{clockText(+x.slice(0, 2), +x.slice(3), lang)}</option>)}</select></label>
        <label className="f">{tr('How long')}<select key={`${visit?.id} ${hours}`} className="inp" name="hours" defaultValue={String(hours)}>{[...new Set([...HOURS, hours])].sort((a, b) => a - b).map((h) => <option key={h} value={h}>{nForm(h, lang, FORMS.hours)}</option>)}</select></label>
      </div>
      <label className="f">{tr('What to do')}<textarea className="inp eg" name="task" required minLength={5} maxLength={600} defaultValue={old?.task ?? String(post?.body ?? '').slice(0, 600)} placeholder={tr('E.g. “Help carry a 75-gallon water heater up the stairs and connect it. Bring your own gloves.”')} /></label>
      <label className="f">{tr('Pay')}<input className="inp" name="pay" required minLength={2} maxLength={160} defaultValue={old?.pay ?? ''} placeholder={tr('E.g. “$200, paid that day”')} /></label>
      <OpenText names="task pay" say="Your colleague reads this before the answer: no client names, phones or street addresses here." />
      {!visit && <div className="inv-addr"><span>{tr('Address')}</span><AddressInput required placeholder={post?.city ? `${tr('Street and house number')}, ${post.city}` : '12 Oak St, San Mateo'} initial={place?.address || undefined} />
        <span className="mu xs">{tr('Before the “Yes” your colleague sees only the city.')}</span></div>}
      <label className="f">{tr('Your phone for that day (optional)')}<input className="inp" name="tel" type="tel" autoComplete="tel" maxLength={30} defaultValue={phone} /><span className="mu xs">{tr('They see it after the “Yes”.')}</span></label>
      <button className="btn">{tr('Send the invite')}</button>
      <span className="mu xs">{!visit && `${tr('Tell your client that a helper comes with you.')} `}{tr('NovaFides only passes the invite on. The pay, the insurance and keeping to the license rules are up to the two of you.')}</span>
    </ActionForm>
  </>);
}
