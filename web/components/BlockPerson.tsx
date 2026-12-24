import { blockPerson } from '@/app/report/actions';
import type { T } from '@/lib/i18n-base';
import ConfirmStep from './ConfirmStep';

/** What one block stops, said wherever a person can be blocked. */
export const BLOCK_STOPS = 'They will not be able to write to you, comment on your posts, answer your questions, ask to be friends or send you new requests, and you will not see what they post. They will not be told. Visits already booked stay.';

/** "Block" with a question first; for a person who is blocked: what that means, and "Unblock". */
export default function BlockPerson({ id, name, blocked, back, tr, className = 'linkbtn xs mu2 tap' }: { id: string; name: string; blocked: boolean; back: string; tr: T; className?: string }) {
  if (!blocked) return <ConfirmStep action={blockPerson} fields={{ id, on: '1', back }} label={tr('Block {name}', { name })} ask={tr('Block {name}?', { name })} note={tr(BLOCK_STOPS)} yes={tr('Yes, block')} className={className} />;
  return (
    <form action={blockPerson} className="note blocked-note">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="on" value="0" /><input type="hidden" name="back" value={back} />
      <span>🚫 {tr('You blocked {name}: they cannot write to you, comment on your posts, ask to be friends or send you new requests.', { name })}</span>
      <button className="btn ghost sm">{tr('Unblock')}</button>
    </form>
  );
}
