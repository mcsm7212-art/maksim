import { addFriend, declineFriend, removeFriend } from '@/app/friends/actions';
import type { T } from '@/lib/i18n-base';
import type { FriendKind } from '@/lib/social';
import ConfirmStep from './ConfirmStep';

/** The friend buttons for one pro: ask, say yes or no to their request, take mine back, or remove the friend (asks first).
 *  `back` is where the answer is shown: the friends page with its search, or the pro's own page. */
export default function FriendButtons({ id, name, kind, back, tr }: { id: string; name: string; kind?: FriendKind; back: string; tr: T }) {
  const One = ({ action, text, ghost }: { action: (f: FormData) => Promise<void>; text: string; ghost?: boolean }) => (
    <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /><button className={`btn sm${ghost ? ' ghost' : ''}`} aria-label={`${text}: ${name}`}>{text}</button></form>
  );
  if (kind === 'friend') return <ConfirmStep action={removeFriend} fields={{ id, back }} label={tr('Remove from friends')} ask={tr('Remove {name} from your friends?', { name })}
    note={tr('You stop seeing each other’s posts for friends. {name} is not told.', { name })} yes={tr('Yes, remove')} className="btn ghost sm" />;
  if (kind === 'incoming') return <><One action={addFriend} text={tr('Accept request')} /><One action={declineFriend} text={tr('Decline')} ghost /></>;
  if (kind === 'outgoing') return <><span className="mu xs">{tr('Request sent')}</span><One action={removeFriend} text={tr('Take back')} ghost /></>;
  return <One action={addFriend} text={`+ ${tr('Add as a friend')}`} ghost={back !== '/friends'} />;
}
