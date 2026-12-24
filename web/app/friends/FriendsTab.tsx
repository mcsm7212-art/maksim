import Link from 'next/link';
import ConfirmStep from '@/components/ConfirmStep';
import FriendButtons from '@/components/FriendButtons';
import NoMessages from '@/components/NoMessages';
import { startChat } from '@/app/messages/actions';
import { setColleagueChat } from '@/app/account/work/actions';
import type { Lang, T } from '@/lib/i18n-base';
import { findHref, type ProQuery, type ProSearch } from '@/lib/find-pros';
import { FRIEND_SAY } from '@/lib/friend-say';
import type { Friend, Hint, Shut } from '@/lib/social';
import type { InviteWith, MayInvite } from '@/lib/job-invites';
import { removeFriend } from './actions';
import BringPro from './BringPro';
import FindPro, { InCommon } from './FindPro';
import JobInvites from './JobInvites';
import Person from './Person';

/** Write to a pro; a pro who takes no messages from other pros has a plain line instead of a button that leads nowhere. */
export function ChatButton({ f, closed, tr }: { f: Friend; closed: boolean; tr: T }) {
  return closed ? <NoMessages tr={tr} />
    : <form action={startChat} data-nav><input type="hidden" name="pro" value={f.slug} /><button className="btn ghost sm" aria-label={`${tr('Message')}: ${f.name}`}>💬 {tr('Message')}</button></form>;
}

/** What a pro does with a colleague from a list: write, call (a number shown to everyone, while they take calls), invite to
 *  a job (a checked pro who takes invites, and only when I may invite). */
export function MateButtons({ f, shut, may, tr }: { f: Friend; shut: Shut; may: MayInvite | 'check'; tr: T }) {
  return <>
    <ChatButton f={f} closed={shut.chat.has(f.id)} tr={tr} />
    {f.phone && <a className="btn ghost sm" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`} aria-label={`${tr('Call')}: ${f.name}, ${f.phone}`}>📞 {tr('Call')}</a>}
    {may === 'yes' && f.checked && !shut.mate.has(f.id) && <Link className="btn ghost sm" href={`/friends/invite?to=${f.slug}`} aria-label={`${tr('Invite to a job')}: ${f.name}`}>🗓 {tr('Invite to a job')}</Link>}
  </>;
}

/** Friends: on the left the people I have (requests to me, job invites, friends), on the right the ones to add (a search, my link,
 *  requests I sent) and who may write to me. A phone shows the two one after the other. */
export default function FriendsTab({ all, invites, may, shut, q, search, hints, checked, chatMode, say, saved, tr, lang }: {
  all: Friend[]; invites: { open: InviteWith[]; past: InviteWith[] }; may: MayInvite | 'check'; shut: Shut; q: ProQuery; search: ProSearch; hints: Map<string, Hint>; checked: boolean; chatMode: string; say?: string; saved?: string; tr: T; lang: Lang;
}) {
  const of = (k: Friend['kind']) => all.filter((f) => f.kind === k);
  const friends = of('friend'), incoming = of('incoming'), outgoing = of('outgoing'), declined = of('declined');
  const known = new Map(all.map((f) => [f.id, f.kind]));
  const said = say ? FRIEND_SAY[say] : undefined;
  const first = (f: Friend) => f.name.split(' ')[0];
  const back = findHref('friends', q);
  return (
    <div className="fr-cols">
      {said && <p id="fr-say" className={`fr-say ${said.ok ? 'okmsg sm' : 'err sm'}`} role="status">{said.ok ? '✓ ' : ''}{tr(said.text)}</p>}

      <div className="fr-side">
      {incoming.length > 0 && <div className="card fr-box pulse-green">
        <h2 className="fr-h">{tr('Friend requests')} <span className="badge ok">{incoming.length}</span></h2>
        {incoming.map((f) => <Person key={f.id} f={f} tr={tr} id={`r-${f.id}`} note={<InCommon h={hints.get(f.id)} tr={tr} lang={lang} />}><FriendButtons id={f.id} name={f.name} checked={f.checked} kind="incoming" back={back} tr={tr} /></Person>)}
      </div>}

      <JobInvites {...invites} may={may} tr={tr} />

      <div className="card fr-box">
        <h2 className="fr-h">{tr('Friends')} <span className="mu sm">({friends.length})</span></h2>
        {friends.map((f) => (
          <Person key={f.id} f={f} tr={tr}>
            <MateButtons f={f} shut={shut} may={may} tr={tr} />
            <ConfirmStep action={removeFriend} fields={{ id: f.id, back, was: 'friend' }} label={tr('Remove')} who={f.name} ask={tr('Remove {name} from your friends?', { name: f.name })}
              note={tr('You stop seeing each other’s posts for friends. {name} is not told.', { name: first(f) })} yes={tr('Yes, remove')} className="linkbtn xs mu" />
          </Person>))}
        {!friends.length && <span className="mu sm">{tr('No friends yet. Find a pro and add them: when they accept, you are friends.')}</span>}
      </div>

      </div>
      <div className="fr-side">
      <div className="card fr-box" id="find">
        <h2 className="fr-h">{tr('Find a pro')}</h2>
        <FindPro tab="friends" q={q} s={search} bring={checked} tr={tr} lang={lang} act={(f) => { const k = known.get(f.id); return k === 'friend' ? <span className="mu xs">✓ {tr('Friend')}</span> : <FriendButtons id={f.id} name={f.name} checked={f.checked} kind={k} back={back} tr={tr} />; }} />
      </div>

      {checked && <BringPro said={saved === 'link' || saved === 'nolink' ? saved : undefined} tr={tr} lang={lang} />}

      {outgoing.length > 0 && <div className="card fr-box">
        <h2 className="fr-h">{tr('Requests you sent')} <span className="mu sm">({outgoing.length})</span></h2>
        {outgoing.map((f) => <Person key={f.id} f={f} tr={tr}><FriendButtons id={f.id} name={f.name} checked={f.checked} kind="outgoing" back={back} tr={tr} /></Person>)}
      </div>}
      {declined.length > 0 && <details className="card fr-box fr-old">
        <summary className="sm">{tr('Declined requests')} ({declined.length})</summary>
        <span className="mu xs">{tr('Only you see this. If you change your mind, add the pro: you are friends at once.')}</span>
        {declined.map((f) => <Person key={f.id} f={f} tr={tr}><FriendButtons id={f.id} name={f.name} checked={f.checked} kind="declined" back={back} tr={tr} /></Person>)}
      </details>}

      <form action={setColleagueChat} className="card fr-box">
        <h2 className="fr-h">✉ {tr('Messages from other pros')}</h2>
        {([['all', 'Any verified pro can message me'], ['contacts', 'Only my friends and pros I asked to be friends'], ['off', 'Nobody: messages from other pros are off']] as const).map(([v, l]) => (
          <label key={v} className="sm" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="mode" value={v} defaultChecked={chatMode === v} /> {tr(l)}</label>))}
        <span className="mu xs">{tr('Clients can always message you. Turning this off also stops replies in old chats with other pros.')}</span>
        <input type="hidden" name="back" value="/friends?tab=friends&ok=chat" />
        <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><button className="btn sm">{tr('Save')}</button>{saved === 'chat' && <span className="okmsg xs" role="status">✓ {tr('Saved.')}</span>}</span>
      </form>
      </div>
    </div>
  );
}
