/* eslint-disable @next/next/no-img-element, @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import ConfirmStep from '@/components/ConfirmStep';
import Figure from '@/components/Figure';
import Fold from '@/components/Fold';
import MoreLink from '@/components/MoreLink';
import PostCard from '@/components/PostCard';
import PostForm from '@/components/PostForm';
import Press from '@/components/Press';
import { addTip, deleteTip, friendStep, removeHelper, saveHelperNote, voteTip } from './actions';
import FindPro from './FindPro';
import FriendsTab, { ChatButton, MateButtons } from './FriendsTab';
import Person from './Person';
import Said from './Said';
import { getMe } from '@/lib/auth';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nWord } from '@/lib/i18n-base';
import { findHref, findPros } from '@/lib/find-pros';
import { friendSay } from '@/lib/friend-say';
import { notesOff } from '@/lib/notes-off';
import { cut, howMany, moreHref } from '@/lib/more';
import { asFriend, askedAfter, closedToMe, FRIEND_COLS, friendsFeed, myFriends, myPostCounts, myWaitingLinks, proHints } from '@/lib/social';
import { mayInvite, myInvites } from '@/lib/job-invites';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('My pro friends', { robots: { index: false } });
export const dynamic = 'force-dynamic';

/** The pro's own corner: friends (who is online), friend requests, pros of other trades to keep, a feed and photos that only
 *  friends see. Ten posts at a time; comments stand on each post's own page. */
export default async function Friends({ searchParams }: { searchParams: Promise<{ find?: string; trade?: string; city?: string; tab?: string; v?: string; ok?: string; say?: string; who?: string; n?: string; new?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My pro friends')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const sp = await searchParams; // (the letter about a friend request leads to its tab: also through the sign-in)
  const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(sp.tab ? `/friends?tab=${encodeURIComponent(sp.tab)}` : '/friends')}`);
  if (!me.pro) redirect('/join/pro');
  const sb = await supabaseServer(); const notes = sp.tab === 'friends' ? await notesTo(sb, me.id, '/friends?tab=friends') : [];
  const [row, all] = await Promise.all([
    sb.from('pros').select('display_name, trade, custom_trade, photo_url, accent, area, online_until, colleague_chat').eq('id', me.id).single().then((r) => read<any>(r)),
    myFriends(),
  ]);
  const friends = all.filter((f) => f.kind === 'friend'), incoming = all.filter((f) => f.kind === 'incoming');
  const acc = row?.accent ?? '#B57A50';
  const online = Boolean(row?.online_until && new Date(row.online_until) > new Date());
  const label = (f: { trade: string; customTrade?: string | null }) => tr(tradeLabel({ trade: f.trade as Trade, customTrade: f.customTrade }));
  type Tab = 'feed' | 'friends' | 'helpers' | 'stores' | 'tools';
  const tab: Tab = (['friends', 'helpers', 'stores', 'tools'] as const).find((x) => x === sp.tab) ?? 'feed';
  const view = sp.tab === 'photos' || sp.v === 'photos' ? 'photos' : sp.tab === 'mine' || sp.v === 'mine' ? 'mine' : 'feed';
  // The numbers are counted in the database; the feed itself comes ten at a time.
  const n = howMany(sp.n);
  const [counts, invites, page] = await Promise.all([myPostCounts(me.id), myInvites({ past: tab === 'friends' ? 10 : 0 }),
    tab === 'feed' && view !== 'photos' ? friendsFeed(view === 'mine' ? [me.id] : [me.id, ...friends.map((f) => f.id)], n + 1) : []]);
  // what waits for me on the Friends tab: requests to be friends, and job invites I have not answered
  const news = incoming.length + invites.open.filter((v) => !v.mine && v.status === 'asked').length;
  const { list: shown, more } = cut(page, n);
  const asked = view === 'mine' ? await askedAfter(shown.map((p) => p.id)) : new Map<string, number>();
  // Pros I need: my private list (any trade), with my note. An example profile saved in the old days stands there too, to be taken off.
  const hRows = read(await sb.from('pro_helpers').select('helper_id, note, created_at').order('created_at'));
  const hIds = (hRows ?? []).map((h) => h.helper_id);
  const hPros = hIds.length ? read<any[] | null>(await sb.from('pros').select(FRIEND_COLS).in('id', hIds)) : [];
  const helpers = (hRows ?? []).flatMap((h) => { const p = (hPros ?? []).find((x: any) => x.id === h.helper_id); return p ? [{ note: h.note as string, f: asFriend(p, 'outgoing') }] : []; });
  const helperSet = new Set(hIds);
  // Pros to add: the ones asked for, or the closest who are not in my list yet; and friends in common with the ones who ask me.
  const q = { text: String(sp.find ?? '').trim().slice(0, 60), trade: String(sp.trade ?? '').slice(0, 60), city: String(sp.city ?? '').slice(0, 60) };
  const mates = tab === 'friends' || tab === 'helpers';
  const [search, hints, may, waiting] = await Promise.all([
    mates ? findPros({ uid: me.id, q, skip: tab === 'helpers' ? helperSet : new Set(all.map((f) => f.id)), others: tab === 'helpers', tr }) : null,
    tab === 'friends' ? proHints(incoming.map((f) => f.id)) : new Map(),
    mates && me.pro.status === 'verified' ? mayInvite(me.id) : 'check' as const,
    tab === 'friends' && me.pro.status === 'pending' ? myWaitingLinks() : null,
  ]);
  // Pros who take no messages from other pros: say that instead of a button that leads nowhere.
  const shut = await closedToMe([...friends.map((f) => f.id), ...hIds]);
  // The friends tab has come: the notes that lead here are read.
  await notesSeen(sb, '/friends?tab=friends', notes);
  const byTrade = new Map<string, typeof helpers>();
  for (const h of helpers) { const k = label(h.f); byTrade.set(k, [...(byTrade.get(k) ?? []), h]); }

  // Stores and tools: advice from pros of my trade, best first
  const kind = tab === 'tools' ? 'tool' : 'store';
  const verified = me.pro.status === 'verified';
  const tipRows = tab === 'stores' || tab === 'tools'
    ? read<any[] | null>(await sb.from('pro_tips').select('id, pro_id, name, place, note, url, created_at, pros!pro_tips_pro_id_fkey(display_name, slug), pro_tip_votes(user_id)').eq('kind', kind).limit(200))
    : null;
  const tips = (tipRows ?? []).map((x: any) => ({ ...x, votes: (x.pro_tip_votes ?? []).length as number, voted: (x.pro_tip_votes ?? []).some((v: any) => v.user_id === me.id), by: Array.isArray(x.pros) ? x.pros[0] : x.pros }))
    .sort((a, b) => b.votes - a.votes || (a.created_at < b.created_at ? 1 : -1));
  const myTrade = label({ trade: row?.trade ?? 'plumbing', customTrade: row?.custom_trade });
  // "Pros I need": what the last button answered, in the row of that pro (in the search, else in my list)
  const added = tab === 'helpers' ? friendSay(sp.say) : undefined; const inFind = (search?.found ?? search?.near ?? []).some((x) => x.f.id === sp.who);
  const line = (id: string, find: boolean) => (added && sp.who === id && find === inFind ? <Said ok={added.ok} text={tr(added.text)} /> : null);

  return (
    <section className="sec pad soc"><div className="in fr" style={{ ['--acc' as string]: acc }}>
      <h1 className="pt">{tr('My pro friends')}</h1>
      <p className="mu soc-why">{tr('Colleagues you know: ask them for a hand, pass them a job, and share posts and photos that only they see.')}</p>
      {/* my card */}
      <header className="card fr-me">
        <span className="fr-me-ava"><Figure name={row?.display_name ?? me.name} accent={acc} photo={row?.photo_url} />{online && <i className="fr-on" title={tr('Online')} />}</span>
        <div className="fr-me-t">
          <b className="fr-me-n">{row?.display_name ?? me.name}</b>
          <span className="mu sm">{label({ trade: row?.trade ?? 'plumbing', customTrade: row?.custom_trade })}{row?.area ? ` · ${row.area}` : ''}</span>
          <Link className="tap sm" href={`/pro/${me.pro.slug}`}>👁 {tr('My page as clients see it')}</Link>
        </div>
        <div className="fr-stats">{([[friends.length, FORMS.friends], [counts.posts, FORMS.posts], [counts.friendPhotos.length, FORMS.friendPhotos]] as const).map(([k, f], i) => <span key={i}><b>{k}</b> {nWord(k, lang, f)}</span>)}</div>
      </header>

      <nav className="fr-tabs" aria-label={tr('Pro network sections')}>
        <Link aria-current={tab === 'feed' ? 'page' : undefined} href="/friends">📰 {tr('Feed')}</Link>
        <Link aria-current={tab === 'friends' ? 'page' : undefined} href="/friends?tab=friends" className={news ? 'pulse-green' : undefined}>🤝 {tr('Friends')} <span className="mu">{friends.length}</span>{news > 0 && <span className="badge ok">+{news}</span>}</Link>
        <Link aria-current={tab === 'helpers' ? 'page' : undefined} href="/friends?tab=helpers">🧰 {tr('Pros I need')} <span className="mu">{helpers.length}</span></Link>
        <Link aria-current={tab === 'stores' ? 'page' : undefined} href="/friends?tab=stores">🏪 {tr('Stores')}</Link>
        <Link aria-current={tab === 'tools' ? 'page' : undefined} href="/friends?tab=tools">🔧 {tr('Tools')}</Link>
        <Link href="/lounge" title={tr('Talk, a hand on a job and jobs to pass, with all checked pros.')}>🛠 {tr('Pro Lounge')}</Link>
      </nav>

      {tab === 'feed' && <div className="fr-grid">
        {/* the feed comes first in the page (on a phone it stands above the short list of friends); a wide screen shows it on the right */}
        <div className="fr-main">
          <Fold label={tr('Share with your friends')} id="new" open={sp.new === '1' || (!shown.length && view !== 'photos')}><PostForm friends waits={!verified} /></Fold>
          <nav className="chips" aria-label={tr('Which posts')}>
            <Link className="chip" aria-current={(view === 'feed') ? 'true' : undefined} href="/friends">{tr('All posts')}</Link>
            <Link className="chip" aria-current={(view === 'mine') ? 'true' : undefined} href="/friends?v=mine">{tr('My posts')} ({counts.posts})</Link>
            {(counts.friendPhotos.length > 0 || view === 'photos') && <Link className="chip" aria-current={(view === 'photos') ? 'true' : undefined} href="/friends?v=photos">🔒 {tr('My photos for friends')} ({counts.friendPhotos.length})</Link>}
          </nav>
          {view === 'photos'
            ? (counts.friendPhotos.length
                ? <div className="fr-photos">{counts.friendPhotos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={u} alt="" loading="lazy" /></a>)}</div>
                : <div className="card empty">{tr('No photos for friends yet. Clients never see what you share with “Friends only”.')} <Link href="/friends?v=photos&new=1">{tr('Share with your friends')}</Link></div>)
            : <>
                <div className="list" id="records">
                  {shown.map((p) => <PostCard key={p.id} p={p} tr={tr} lang={lang} mine={p.pro.id === me.id} meId={me.id} admin={me.role === 'admin'} path="/friends" tools={view === 'mine'} asked={asked.get(p.id)} />)}
                  {!shown.length && <div className="card empty">{verified ? <>{tr('Nothing here yet. Write the first post: your friends will see it.')} {!friends.length && <Link href="/friends?tab=friends#find">{tr('Find and add friends')}</Link>}</> : tr('Nothing here yet. Friends open once your profile is checked.')}</div>}
                </div>
                <MoreLink href={moreHref('/friends', { v: view === 'mine' ? 'mine' : null }, n)} more={more} n={shown.length} />
              </>}
        </div>
        {/* a phone has the tab "Friends" for it, right above */}
        <section className="fr-side fr-few" aria-label={tr('Friends')}>
          <div className="card fr-box">
            <b><Link href="/friends?tab=friends">{tr('Friends')}</Link> <span className="mu sm">({friends.length})</span></b>
            {friends.slice(0, 8).map((f) => <Person key={f.id} f={f} tr={tr}><ChatButton f={f} closed={shut.chat.has(f.id)} tr={tr} /></Person>)}
            {!friends.length && <span className="mu sm">{tr('No friends yet.')}</span>}
            <Link className="xs" href={`/friends?tab=friends${friends.length > 8 ? '' : '#find'}`}>{tr(friends.length > 8 ? 'All friends' : 'Find and add friends')} →</Link>
          </div>
        </section>
      </div>}

      {tab === 'friends' && <FriendsTab all={all} waiting={waiting ?? []} invites={invites} may={may} shut={shut} q={q} search={search!} hints={hints} checked={me.pro.status === 'verified'} chatMode={row?.colleague_chat ?? 'all'} say={sp.say} mute={sp.say === 'sent' && await notesOff(me.id, 'friends')} who={sp.who} saved={sp.ok} tr={tr} lang={lang} />}

      {tab === 'helpers' && <div className="fr-main">
        <div className="card fr-box">
          <b>🧰 {tr('Pros I need')}</b>
          <span className="mu sm">{tr('Your private list of pros from other trades: an electrician, a tile setter, a roofer you trust. Keep them here so you never lose them. Only you see this list, and the pro does not have to add you back.')}</span>
          <FindPro tab="helpers" q={q} s={search!} bring={me.pro.status === 'verified'} tr={tr} lang={lang} act={(f) => <>{helperSet.has(f.id) ? <span className="mu xs">✓ {tr('In your list')}</span>
            : <Press action={friendStep}><input type="hidden" name="do" value="need" /><input type="hidden" name="id" value={f.id} /><input type="hidden" name="back" value={findHref('helpers', q)} /><button className="btn ghost sm" aria-label={`${tr('Add to my list')}: ${f.name}`}>+ {tr('Add to my list')}</button></Press>}{line(f.id, true)}</>} />
        </div>
        {[...byTrade.entries()].map(([k, list]) => (
          <div key={k} className="card fr-box">
            <b>{k} <span className="mu sm">({list.length})</span></b>
            {list.map(({ f, note }) => (
              <div key={f.id} className="fr-helper">
                <Person f={f} tr={tr} note={f.demo && note ? <span className="mu xs">{note}</span> : null}>
                  <MateButtons f={f} shut={shut} may={may} tr={tr} />
                  <ConfirmStep act={removeHelper} fields={{ id: f.id }} label={tr('Remove')} who={f.name} ask={tr('Remove {name} from this list?', { name: f.name })} note={tr('Your note about them goes too.')} yes={tr('Yes, remove')} className="linkbtn xs mu" />
                  {line(f.id, false)}
                </Person>
                {!f.demo && <ActionForm action={saveHelperNote} className="fr-note" okText keep><input type="hidden" name="id" value={f.id} /><input className="inp" name="note" defaultValue={note} maxLength={200} placeholder={tr('My note: good with panels…')} aria-label={`${tr('My note')}: ${f.name}`} /><button className="btn ghost sm">{tr('Save')}</button></ActionForm>}
              </div>))}
          </div>))}
        {!helpers.length && <div className="card empty">{tr('Your list is empty. Find a pro above and add them.')}</div>}
      </div>}

      {(tab === 'stores' || tab === 'tools') && <div className="fr-main">
        <div className="card fr-box">
          <b>{tab === 'stores' ? '🏪' : '🔧'} {tr(tab === 'stores' ? 'Useful stores' : 'Useful tools')} · {myTrade}</b>
          <span className="mu sm">{tr(tab === 'stores'
            ? 'Stores that pros of your trade recommend, with their advice. Only pros of your trade see this list and vote, so the rating is from people who do the same work.'
            : 'Tools that pros of your trade recommend, with their advice. Only pros of your trade see this list and vote, so the rating is from people who do the same work.')}</span>
          {verified
            ? <details className="fr-add" open={!tips.length}>
                <summary className="add-own"><i aria-hidden>+</i><b>{tr(tab === 'stores' ? 'Add a store' : 'Add a tool')}</b></summary>
                <ActionForm action={addTip} draft={`tip_${kind}`} className="fr-tipform" okText>
                  <input type="hidden" name="kind" value={kind} />
                  <input className="inp" name="name" required minLength={2} maxLength={80} placeholder={tr(tab === 'stores' ? 'Store name, e.g. Ferguson' : 'Tool, e.g. Milwaukee M18')} aria-label={tr('Name')} />
                  <input className="inp" name="place" maxLength={60} placeholder={tr(tab === 'stores' ? 'City or area' : 'Where to buy')} aria-label={tr(tab === 'stores' ? 'City or area' : 'Where to buy')} />
                  <textarea className="inp" name="note" maxLength={300} rows={2} placeholder={tr('Your advice in English: why it is good, what to know')} aria-label={tr('Your advice')} />
                  <input className="inp" name="url" maxLength={300} placeholder={tr('Link (optional)')} aria-label={tr('Link (optional)')} />
                  <button className="btn sm">{tr('Share with my trade')}</button>
                </ActionForm>
              </details>
            : <span className="mu sm">🔒 {tr('Tips open once your profile is verified.')}</span>}
        </div>
        {tips.map((x, i) => (
          <div key={x.id} className="card fr-tip">
            <span className="fr-rank">{i + 1}</span>
            <div className="fr-tip-t">
              <b>{x.name}</b>{x.place && <span className="mu sm"> · {x.place}</span>}
              {x.note && <p lang={textLang(x.note)}>{x.note}</p>}
              <span className="mu xs" style={{ display: 'block' }}>{x.by?.slug && <>{tr('Advice from')} <Link href={`/${x.by.slug}`}>{x.by.display_name}</Link></>}{x.by?.slug && x.url && ' · '}{x.url && <a href={x.url} target="_blank" rel="noreferrer nofollow">{tr('Open the site')} ↗</a>}</span>
            </div>
            <span className="chips">
              {x.pro_id === me.id
                ? <><span className="fr-votes" title={tr('Votes from pros of your trade')}>👍 {x.votes}</span><ConfirmStep act={deleteTip} fields={{ id: String(x.id) }} label={tr('Delete')} who={x.name} ask={tr('Delete this advice?')} note={tr('The votes for it go too.')} yes={tr('Yes, delete')} className="btn ghost sm" /></>
                : <ActionForm action={voteTip}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="on" value={x.voted ? '0' : '1'} /><button className={`btn sm${x.voted ? '' : ' ghost'}`} aria-pressed={x.voted} title={tr(x.voted ? 'Take my vote back' : 'I recommend it too')}>👍 {x.votes}</button></ActionForm>}
            </span>
          </div>))}
        {verified && !tips.length && <div className="card empty">{tr(tab === 'stores' ? 'No stores yet. Be the first: share a store you trust with pros of your trade.' : 'No tools yet. Be the first: share a tool you trust with pros of your trade.')}</div>}
      </div>}
    </div></section>
  );
}
