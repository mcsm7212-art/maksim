import { addFriend, declineFriend, removeFriend } from '@/app/friends/actions';
import type { T } from '@/lib/i18n-base';
import type { FriendKind } from '@/lib/social';
import ConfirmStep from './ConfirmStep';
import SubmitButton from './SubmitButton';

/** The friend buttons for one pro: ask, say yes or no to their request, take mine back, or remove the friend (asks first).
 *  `back` is where the answer is shown: the friends page with its search, or the pro's own page. A pro whose profile is not
 *  checked yet cannot be a friend (database: pro_contacts_before, 0093): said in place of a button that would only fail.
 *  `mine`: my own profile is checked. Until then nobody is asked and nobody accepted; the page says so once, above the list. */
export default function FriendButtons({ id, name, kind, checked = true, mine = true, back, tr }: { id: string; name: string; kind?: FriendKind; checked?: boolean; mine?: boolean; back: string; tr: T }) {
  const One = ({ action, text, ghost, again }: { action: (f: FormData) => Promise<void>; text: string; ghost?: boolean; /** pressed when the sign-in had ended (lib/again.ts) */ again?: string }) => (
    <form action={action} data-again={again}><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /><SubmitButton className={`btn sm${ghost ? ' ghost' : ''}`} label={`${text}: ${name}`}>{text}</SubmitButton></form>
  );
  if (kind === 'friend') return <ConfirmStep action={removeFriend} fields={{ id, back, was: 'friend' }} label={tr('Remove from friends')} ask={tr('Remove {name} from your friends?', { name })}
    note={tr('You stop seeing each other’s posts for friends. {name} is not told.', { name })} yes={tr('Yes, remove')} className="btn ghost sm" />;
  if (kind === 'incoming') return <>{!mine ? null : checked ? <One action={addFriend} text={tr('Accept request')} /> : <span className="mu xs">{tr('You can say yes once the profile is checked')}</span>}<One action={declineFriend} text={tr('Decline')} ghost /></>;
  if (kind === 'outgoing') return <><span className="mu xs">{tr('Request sent')}</span><One action={removeFriend} text={tr('Take back')} ghost /></>;
  if (!mine) return null;
  if (!checked) return <span className="mu xs">{tr('You can add {name} to friends and invite them to a job once the profile is checked.', { name })}</span>;
  return <One action={addFriend} text={`+ ${tr('Add as a friend')}`} ghost={back !== '/friends'} again="friend" />;
}
