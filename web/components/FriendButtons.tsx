import { friendStep } from '@/app/friends/actions';
import type { T } from '@/lib/i18n-base';
import type { FriendKind } from '@/lib/social';
import ConfirmStep from './ConfirmStep';
import Press from './Press';

/** The friend buttons for one pro: ask, say yes or no to their request, take mine back, or remove the friend (asks first).
 *  Without a signal the page stays, and says so under the button. `back` is where the answer is shown: the friends page with its search, or the pro's own page. A pro whose profile is not
 *  checked yet cannot be a friend (database: pro_contacts_before, 0093): said in place of a button that would only fail.
 *  `mine`: my own profile is checked. Until then nobody is asked and nobody accepted; the page says so once, above the list. */
export default function FriendButtons({ id, name, kind, checked = true, mine = true, back, tr }: { id: string; name: string; kind?: FriendKind; checked?: boolean; mine?: boolean; back: string; tr: T }) {
  const One = ({ step, text, ghost, again }: { step: 'add' | 'decline' | 'remove'; text: string; ghost?: boolean; /** pressed when the sign-in had ended (lib/again.ts) */ again?: string }) => (
    <Press action={friendStep}><input type="hidden" name="do" value={step} /><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /><button className={`btn sm${ghost ? ' ghost' : ''}`} data-again={again} aria-label={`${text}: ${name}`}>{text}</button></Press>
  );
  if (kind === 'friend') return <ConfirmStep act={friendStep} fields={{ do: 'remove', id, back, was: 'friend' }} label={tr('Remove from friends')} ask={tr('Remove {name} from your friends?', { name })}
    note={tr('You stop seeing each other’s posts for friends. {name} is not told.', { name })} yes={tr('Yes, remove')} className="btn ghost sm" />;
  if (kind === 'incoming') return <>{!mine ? null : checked ? <One step="add" text={tr('Accept request')} /> : <span className="mu xs">{tr('You can say yes once the profile is checked')}</span>}<One step="decline" text={tr('Decline')} ghost /></>;
  if (kind === 'outgoing') return <><span className="mu xs">{tr('Request sent')}</span><One step="remove" text={tr('Take back')} ghost /></>;
  if (!mine) return null;
  if (!checked) return <span className="mu xs">{tr('You can add {name} to friends and invite them to a job once the profile is checked.', { name })}</span>;
  return <One step="add" text={`+ ${tr('Add as a friend')}`} ghost={back !== '/friends'} again="friend" />;
}
