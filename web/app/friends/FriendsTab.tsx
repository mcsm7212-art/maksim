import Link from 'next/link';
import ConfirmStep from '@/components/ConfirmStep';
import FriendButtons from '@/components/FriendButtons';
import { startChat } from '@/app/messages/actions';
import { setColleagueChat } from '@/app/account/work/actions';
import type { T } from '@/lib/i18n-base';
import { FRIEND_SAY } from '@/lib/friend-say';
import type { Friend } from '@/lib/social';
import type { InviteWith } from '@/lib/job-invites';
import { removeFriend } from './actions';
import JobInvites from './JobInvites';
import Person from './Person';

/** Write to a pro; a pro who takes no messages from other pros has a plain line instead of a button that leads nowhere. */
export function ChatButton({ f, closed, tr }: { f: Friend; closed: boolean; tr: T }) {
  return closed ? <span className="mu xs">🔕 {tr('Takes no messages')}</span>
    : <form action={startChat} data-nav><input type="hidden" name="pro" value={f.slug} /><button className="btn ghost sm" aria-label={`${tr('Message')}: ${f.name}`}>💬 {tr('Message')}</button></form>;
}

/** What a pro does with a colleague from a list: write, call (a number shown to everyone, while they take calls), invite to a job. */
export function MateButtons({ f, closed, tr }: { f: Friend; closed: boolean; tr: T }) {
  return <>
    <ChatButton f={f} closed={closed} tr={tr} />
    {f.phone && <a className="btn ghost sm" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`} aria-label={`${tr('Call')}: ${f.name}, ${f.phone}`}>📞 {tr('Call')}</a>}
    {!closed && <Link className="btn ghost sm" href={`/friends/invite?to=${f.slug}`} aria-label={`${tr('Invite to a job')}: ${f.name}`}>🗓 {tr('Invite to a job')}</Link>}
  </>;
}

/** Friends: requests to me (yes or no), my friends, requests I sent, pros to add, and who may write to me. */
export default function FriendsTab({ all, invites, noChat, find, found, chatMode, say, chatSaved, tr }: {
  all: Friend[]; invites: { open: InviteWith[]; past: InviteWith[] }; noChat: Set<string>; find: string; found: Friend[] | null; chatMode: string; say?: string; chatSaved: boolean; tr: T;
}) {
  const of = (k: Friend['kind']) => all.filter((f) => f.kind === k);
  const friends = of('friend'), incoming = of('incoming'), outgoing = of('outgoing'), declined = of('declined');
  const known = new Map(all.map((f) => [f.id, f.kind]));
  const said = say ? FRIEND_SAY[say] : undefined;
  const first = (f: Friend) => f.name.split(' ')[0];
  const back = find ? `/friends?${new URLSearchParams({ tab: 'friends', find })}` : '/friends';
  return (
    <div className="fr-cols">
      {said && <p id="fr-say" className={`fr-say ${said.ok ? 'okmsg sm' : 'err sm'}`} role="status">{said.ok ? '✓ ' : ''}{tr(said.text)}</p>}

      {incoming.length > 0 && <div className="card fr-box pulse-green">
        <h2 className="fr-h">{tr('Friend requests')} <span className="badge ok">{incoming.length}</span></h2>
        {incoming.map((f) => <Person key={f.id} f={f} tr={tr} id={`r-${f.id}`}><FriendButtons id={f.id} name={f.name} kind="incoming" back={back} tr={tr} /></Person>)}
      </div>}

      <JobInvites {...invites} tr={tr} />

      <div className="card fr-box">
        <h2 className="fr-h">{tr('Friends')} <span className="mu sm">({friends.length})</span></h2>
        {friends.map((f) => (
          <Person key={f.id} f={f} tr={tr}>
            <MateButtons f={f} closed={noChat.has(f.id)} tr={tr} />
            <ConfirmStep action={removeFriend} fields={{ id: f.id, back }} label={tr('Remove')} ask={tr('Remove {name} from your friends?', { name: f.name })}
              note={tr('You stop seeing each other’s posts for friends. {name} is not told.', { name: first(f) })} yes={tr('Yes, remove')} className="linkbtn xs mu" />
          </Person>))}
        {!friends.length && <span className="mu sm">{tr('No friends yet. Find a pro below and add them: when they accept, you are friends.')}</span>}
      </div>

      <div className="card fr-box">
        <h2 className="fr-h">{tr('Find a pro')}</h2>
        <form className="chips" action="/friends" method="get"><input type="hidden" name="tab" value="friends" /><input className="inp" name="find" defaultValue={find} placeholder={tr('Find a pro by name')} aria-label={tr('Find a pro by name')} style={{ flex: '1 1 140px' }} /><button className="btn ghost sm">{tr('Find')}</button></form>
        {found?.map((f) => { const k = known.get(f.id); return (
          <Person key={f.id} f={f} tr={tr}>{k === 'friend' ? <span className="mu xs">✓ {tr('Friend')}</span> : <FriendButtons id={f.id} name={f.name} kind={k} back={back} tr={tr} />}</Person>); })}
        {found && !found.length && <span className="mu sm">{tr('Nobody found by that name.')}</span>}
      </div>

      {outgoing.length > 0 && <div className="card fr-box">
        <h2 className="fr-h">{tr('Requests you sent')} <span className="mu sm">({outgoing.length})</span></h2>
        {outgoing.map((f) => <Person key={f.id} f={f} tr={tr}><FriendButtons id={f.id} name={f.name} kind="outgoing" back={back} tr={tr} /></Person>)}
      </div>}
      {declined.length > 0 && <details className="card fr-box fr-old">
        <summary className="sm">{tr('Declined requests')} ({declined.length})</summary>
        <span className="mu xs">{tr('Only you see this. If you change your mind, add the pro: you are friends at once.')}</span>
        {declined.map((f) => <Person key={f.id} f={f} tr={tr}><FriendButtons id={f.id} name={f.name} kind="declined" back={back} tr={tr} /></Person>)}
      </details>}

      <form action={setColleagueChat} className="card fr-box">
        <h2 className="fr-h">✉ {tr('Messages from other pros')}</h2>
        {([['all', 'Any verified pro can message me'], ['contacts', 'Only my friends'], ['off', 'Nobody: messages from other pros are off']] as const).map(([v, l]) => (
          <label key={v} className="sm" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="mode" value={v} defaultChecked={chatMode === v} /> {tr(l)}</label>))}
        <span className="mu xs">{tr('Clients can always message you. Turning this off also stops replies in old chats with other pros.')}</span>
        <input type="hidden" name="back" value="/friends?tab=friends&ok=chat" />
        <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><button className="btn sm">{tr('Save')}</button>{chatSaved && <span className="okmsg xs" role="status">✓ {tr('Saved.')}</span>}</span>
      </form>
    </div>
  );
}
