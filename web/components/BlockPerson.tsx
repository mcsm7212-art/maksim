import { blockPerson } from '@/app/report/actions';
import type { T } from '@/lib/i18n-base';
import ConfirmStep from './ConfirmStep';

/** What one block stops, said wherever a person can be blocked. */
export const BLOCK_STOPS = 'They will not be able to write to you, comment on your posts, answer your questions, ask to be friends or send you new requests, and you will not see what they post. They will not be told. Visits already booked stay.';
/** What it ends between two pros besides (database: block_after 0094, invites_end 0097). */
export const BLOCK_PROS = 'Between pros: you stop being friends, and a job you agreed on by an invite is called off. The other pro gets a note that the job is off, without the reason.';
export const blockSay = (tr: T, pros?: boolean) => (pros ? `${tr(BLOCK_STOPS)} ${tr(BLOCK_PROS)}` : tr(BLOCK_STOPS));

/** "Block" with a question first; for a person who is blocked: what that means, and "Unblock". `pros`: both are pros.
 *  `go`: after the block the page `back` opens, for a place that is not there any more once its writer is blocked. */
export default function BlockPerson({ id, name, blocked, back, pros, go, tr, className = 'linkbtn xs mu2 tap' }: { id: string; name: string; blocked: boolean; back: string; pros?: boolean; go?: boolean; tr: T; className?: string }) {
  if (!blocked) return <ConfirmStep action={blockPerson} fields={{ id, on: '1', back, ...(go ? { go: '1' } : {}) }} label={tr('Block {name}', { name })} ask={tr('Block {name}?', { name })} note={blockSay(tr, pros)} yes={tr('Yes, block')} className={className} />;
  return (
    <form action={blockPerson} className="note blocked-note">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="on" value="0" /><input type="hidden" name="back" value={back} />
      <span>🚫 {tr('You blocked {name}: they cannot write to you, comment on your posts, ask to be friends or send you new requests.', { name })}</span>
      <button className="btn ghost sm">{tr('Unblock')}</button>
    </form>
  );
}
