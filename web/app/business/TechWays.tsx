import Press from '@/components/Press';
import type { T } from '@/lib/i18n-base';
import { writeToTech } from './actions';

/** How the office reaches a technician of its team: the chat (the one the technician opens with "Write to the office") and the phone, when
 *  their page shows one. `chat` is false for somebody who keeps the office too (nobody writes to an office of their own) and for one
 *  who left the team. */
export default function TechWays({ id, name, phone, chat, tr, className = 'linkbtn xs' }: { id: string; name: string; phone: string | null; chat: boolean; tr: T; className?: string }) {
  if (!chat && !phone) return null;
  return (
    <span className="tech-ways">
      {chat && <Press action={writeToTech} nav><input type="hidden" name="tech" value={id} /><button className={className}>💬 {tr('Write to {name}', { name: name.split(' ')[0] })}</button></Press>}
      {phone && <a className={className} href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`${tr('Call')}: ${name}, ${phone}`}>📞 <span className="num">{phone}</span></a>}
    </span>
  );
}
