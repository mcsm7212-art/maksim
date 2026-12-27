import { blockStep } from '@/app/report/actions';
import type { T } from '@/lib/i18n-base';
import ConfirmStep from './ConfirmStep';
import Press from './Press';

/** What one block stops, said wherever a person can be blocked. */
export const BLOCK_STOPS = 'They will not be able to write to you, comment on your posts, answer your questions, ask to be friends or send you new requests, and you will not see what they post. They will not be told. Visits already booked stay.';
/** What it ends between two pros besides (database: block_after 0094, invites_end 0097). */
export const BLOCK_PROS = 'Between pros: you stop being friends, and a job you agreed on by an invite is called off. The other pro gets a note that the job is off, without the reason.';
/** An owner or a manager blocks for the whole office: nobody of it gets this person's messages (messages_block_guard, booking_block_guard). */
export const BLOCK_OFFICE = 'Your whole office stops getting messages from {name}, and they cannot send your company new requests.';
/** The colleagues see the block, and take it back, in the company's chat with this person only (chat_blocked, office_unblock). */
export const OFFICE_BACK = 'Anyone in the office can take the block back.';
export const blockSay = (tr: T, pros?: boolean, office?: string, chat?: boolean) => [office && tr(BLOCK_OFFICE, { name: office }), office && chat && tr(OFFICE_BACK), tr(BLOCK_STOPS), pros && tr(BLOCK_PROS)].filter(Boolean).join(' ');

/** "Block" with a question first; for a person who is blocked: what that means, and "Unblock". `pros`: both are pros. `office`: the one
 *  who blocks speaks for a company ('chat': in the company's own chat with this person). `go`: after the block the page `back` opens, for a place that is not there any more once its
 *  writer is blocked. What did not work is said in place: nobody takes a block for made that was not. */
export default function BlockPerson({ id, name, blocked, back, pros, office, go, tr, className = 'linkbtn xs mu2' }: { id: string; name: string; blocked: boolean; back: string; pros?: boolean; office?: boolean | 'chat'; go?: boolean; tr: T; className?: string }) {
  if (!blocked) return <ConfirmStep act={blockStep} fields={{ id, on: '1', back, ...(go ? { go: '1' } : {}) }} label={tr('Block {name}', { name })} ask={tr('Block {name}?', { name })} note={blockSay(tr, pros, office ? name : undefined, office === 'chat')} yes={tr('Yes, block')} className={className} />;
  return (
    <Press action={blockStep} className="note blocked-note">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="on" value="0" /><input type="hidden" name="back" value={back} />
      <span>🚫 {tr('You blocked {name}: they cannot write to you, comment on your posts, answer your questions, ask to be friends or send you new requests.', { name })}</span>
      <button className="btn ghost sm">{tr('Unblock')}</button>
    </Press>
  );
}
