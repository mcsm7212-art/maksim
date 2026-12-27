import Link from 'next/link';
import { redirect } from 'next/navigation';
import Fold from '@/components/Fold';
import LoungeCard, { LOUNGE_KINDS } from '@/components/LoungeCard';
import MoreLink from '@/components/MoreLink';
import OpenText from '@/components/OpenText';
import PhotoPicker from '@/components/PhotoPicker';
import Press from '@/components/Press';
import RulesLine from '@/components/RulesLine';
import { openChat } from '@/app/messages/actions';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { TRADES, TRADE_KEYS } from '@/lib/catalog';
import { loungeFeed } from '@/lib/community';
import { getLang, getT, titled } from '@/lib/i18n';
import { mayInvite } from '@/lib/job-invites';
import { cut, howMany, moreHref } from '@/lib/more';
import { closedToMe } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificDayPlus, pacificToday } from '@/lib/time';
import NewPost from './NewPost';

export const generateMetadata = titled('Pro Lounge');
export const dynamic = 'force-dynamic';
type Kind = keyof typeof LOUNGE_KINDS;
const KINDS = Object.keys(LOUNGE_KINDS) as Kind[];
/** A technician neither hires a helper nor passes on a job of the company: what stands at these two choices in place of the law. */
const BY_OFFICE = [['only-help', 'You work for a company, so its office decides who comes to its jobs. Write to the office what help you need and when.'], ['only-handoff', 'Your company’s office decides who comes to its jobs. Write to the office.']] as const;

/** Checked pros among themselves. The only place to ask for a hand or to pass a job; replies stand on each post's own page. */
export default async function Lounge({ searchParams }: { searchParams: Promise<{ kind?: string; id?: string; n?: string; new?: string }> }) {
  const sp = await searchParams;
  if (sp.id) redirect(`/lounge/${encodeURIComponent(sp.id)}`); // links of old notifications and messages
  const me = await getMe(); const tr = await getT(); const lang = await getLang();
  const kind = Object.hasOwn(LOUNGE_KINDS, sp.kind ?? '') ? (sp.kind as Kind) : null, n = howMany(sp.n);
  if (isLive() && !me) redirect(`/login?next=${encodeURIComponent(kind ? `/lounge?kind=${kind}` : '/lounge')}`);
  const pro = me?.pro?.status === 'verified', ok = !isLive() || pro || me?.role === 'admin';
  // (`mates`: the other checked pros here; an addition, so a number that did not come says nothing)
  const [rows, may, mates] = ok ? await Promise.all([loungeFeed(kind, me?.id, n + 1), pro ? mayInvite(me!.id) : null,
    pro ? (await supabaseServer()).from('pros').select('id', { count: 'exact', head: true }).eq('status', 'verified').eq('is_demo', false).neq('id', me!.id).then((r) => r.count) : null]) : [[], null, null];
  const alone = mates === 0;
  const { list, more } = cut(rows, n);
  const { chat: closed } = await closedToMe([...new Set(list.map((p) => p.proId))]); // who takes no messages
  const today = pacificToday(), office = may === 'office' ? me!.companies.find((c) => c.id === me!.pro!.company_id)?.slug : null;
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('For verified pros only')}</div>
      <h1 className="pt">{tr('Pro Lounge')}</h1>
      <p className="mu soc-why">{kind === 'idea' ? tr('Tell us what to add or fix on NovaFides. Colleagues vote, the most wanted ideas go first, and the site owner answers each one.')
        : tr('Talk shop with other verified pros, ask for a hand on a big job, or pass a job you cannot take to a colleague you trust. Clients never see what is written here.')}</p>
      {!ok && <div className="card empty">{me?.pro ? <>{tr('The Lounge opens once your profile is verified.')} <Link href="/account#first-steps">{tr('First steps')}</Link></> : <>{tr('The Lounge is for verified pros.')} <Link href="/join">{tr('Join as a pro')}</Link></>}</div>}
      {ok && <>
        {pro && <Fold label={tr('New post')} id="new" open={sp.new === '1' || (!list.length && !kind)}>
          {/* the button "Write to the office" stands in the form of the post, and its own form here: what it has to say is not taken for an answer to "Post" */}
          {office && <Press id="to-office" action={openChat} nav><input type="hidden" name="company" value={office} /></Press>}
          <NewPost topic={kind} topics={Object.fromEntries(KINDS.map((k) => [k, tr(LOUNGE_KINDS[k])]))} at={`/lounge?${kind ? `kind=${kind}&` : ''}new=1`} draft={`lounge_${kind ?? ''}`}>
            <div className="chips" role="group" aria-label={tr('What is it?')}>{KINDS.map((k, i) => (
              <label key={k} className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="kind" value={k} defaultChecked={kind ? k === kind : i === 0} style={{ marginRight: 6 }} />{tr(LOUNGE_KINDS[k])}</label>))}</div>
            {/* what California law says about these two, right at the choice (shown with it: .only-help, .only-handoff) */}
            {may === 'office' ? BY_OFFICE.map(([at, say]) => (
              <div key={at} className={`note sm ${at}`} style={{ margin: 0 }}>{tr(say)}{office && <div className="chips" style={{ marginTop: 8 }}><button className="btn ghost sm" form="to-office">💬 {tr('Write to the office')}</button></div>}</div>)) : <>
            <p className="note law sm only-help" style={{ margin: 0 }}>⚖️ {may === 'pending' && <>{tr('NovaFides is still checking your contractor license. The invite form opens after the check.')} </>}{tr(may === 'license' ? 'For contractor work: without a contractor license you may do small jobs only, and with no hired helper (California Business and Professions Code 7048). Offer the whole job under “Passing a job”, or ask for advice under “Talk shop”.'
              : 'If the whole job costs $1,000 or more or needs a building permit, a helper without a license may come only as your employee: under your direction and for wages through payroll, not as a subcontractor (California Business and Professions Code 7048, 7053, 7118).')}</p>
            <p className="note law sm only-handoff" style={{ margin: 0 }}>⚖️ {tr('Ask your client first. A job of $1,000 or more, or one that needs a permit, may go only to a pro with a contractor license.')}</p></>}
            <textarea className="inp eg" name="body" maxLength={1500} required placeholder={tr('E.g. “Panel upgrade in Belmont next Tuesday, need a second electrician for half a day.”')} aria-label={tr('New post')} />
            <OpenText say="No client names or addresses here. Agree on details in private messages." />
            <label className="f only-help">{tr('Which day? (optional)')}<input className="inp" type="date" name="need_on" min={today} max={pacificDayPlus(180)} style={{ width: 'auto', alignSelf: 'flex-start' }} /></label>
            <div className="chips">
              <select className="inp" name="trade" defaultValue="" style={{ width: 'auto' }} aria-label={tr('Trade')}><option value="">{tr('Any trade')}</option>
                {TRADE_KEYS.map((t) => <option key={t} value={t}>{tr(TRADES[t].name)}</option>)}</select>
              <select className="inp" name="city" defaultValue="" style={{ width: 'auto' }} aria-label={tr('City')}><option value="">{tr('City (optional)')}</option>
                {CITIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
            </div>
            <PhotoPicker name="l_photo" prefix="lounge" draft={`lounge_${kind ?? ''}`} max={4} label={tr('Add photos')} closed />
            <p className="mu xs" style={{ margin: 0 }}>👁 {tr(alone ? 'You are the only checked pro here now: those who join will read this post. Clients cannot.' : 'All checked pros can read this post. Clients cannot.')}</p>
            <button className="btn" style={{ alignSelf: 'flex-start' }}>{tr('Post')}</button>
          </NewPost>
        </Fold>}
        <nav className="chips" style={{ margin: '14px 0' }} aria-label={tr('Which posts')}>
          <Link className="chip" aria-current={!kind ? 'true' : undefined} href="/lounge">{tr('All')}</Link>
          {KINDS.map((k) => <Link key={k} className="chip" aria-current={kind === k ? 'true' : undefined} href={`/lounge?kind=${k}`}>{tr(LOUNGE_KINDS[k])}</Link>)}
        </nav>
        <div className="list" id="records">
          {list.map((p) => <LoungeCard key={p.id} p={p} me={me} tr={tr} lang={lang} closed={closed.has(p.proId)} />)}
          {isLive() && !list.length && <div className="card empty">{pro ? tr(alone ? 'Nothing here yet: you are the first checked pro here. What you write waits for those who join.' : 'Nothing here yet. Start the conversation.') : tr('Nothing here yet. Only checked pros write here; you answer their ideas.')} {pro && kind && <Link href={`/lounge?kind=${kind}&new=1`}>{tr('New post')}</Link>}{!pro && kind && <Link href="/lounge">{tr('All')}</Link>}</div>}
        </div>
        <MoreLink href={moreHref('/lounge', { kind }, n)} more={more} n={list.length} />
        <RulesLine tr={tr} />
      </>}
    </div></section>
  );
}
