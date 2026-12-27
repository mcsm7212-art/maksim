import Link from 'next/link';
import type { T } from '@/lib/i18n-base';
import { inviteState, inviteWhen, type InviteWith, type MayInvite } from '@/lib/job-invites';
import { textLang } from '@/lib/text-lang';

/** One job invite as a line that opens its page: who, when and where, what to do, and what it is at now. */
export function InviteLine({ v, tr }: { v: InviteWith; tr: T }) {
  const st = inviteState(v, v.mine, v.name, tr);
  return (
    <Link className={`inv-line${!v.mine && v.status === 'asked' && st.tone === 'p' ? ' hot' : ''}`} href={`/friends/job/${v.id}`}>
      <span><b>{!v.name ? tr(v.mine ? 'You invited a colleague' : 'A colleague invites you') : v.mine ? tr('You invited {name}', { name: v.name }) : tr('{name} invites you', { name: v.name })}</b> <span className={`badge ${st.tone}`}>{st.text}</span></span>
      <span className="sm">{inviteWhen(v, tr)} · {v.city}</span>
      <span className="mu sm inv-task" lang={textLang(v.task)}>{v.task}</span>
    </Link>
  );
}
/** Who cannot invite reads it here, before the tap; an invite from a colleague still comes to this card. */
const CANNOT = {
  license: 'A colleague can invite you: the invite comes here. To invite a helper to contractor work, you need a contractor license (California Business and Professions Code 7048).',
  pending: 'A colleague can invite you: the invite comes here. You can invite helpers after NovaFides checks your contractor license.',
  office: 'A colleague can invite you: the invite comes here. Helpers for your company’s jobs are invited by its office.',
  check: 'Job invites open once your profile is checked.',
};
/** Job invites on the Friends tab: the ones that wait for my answer first, then by day; the closed ones folded. */
export default function JobInvites({ open, past, may, tr }: { open: InviteWith[]; past: InviteWith[]; /** may I invite; `check`: my profile is not checked yet */ may: MayInvite | 'check'; tr: T }) {
  const wait = open.filter((v) => !v.mine && v.status === 'asked');
  return (
    <div className={`card fr-box${wait.length ? ' pulse-green' : ''}`} id="jobs" style={{ scrollMarginTop: 90 }}>
      <h2 className="fr-h">🗓 {tr('Job invites')} {wait.length > 0 && <span className="badge ok">{wait.length}</span>}</h2>
      {[...wait, ...open.filter((v) => !wait.includes(v))].map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}
      {!open.length && <span className="mu sm">{tr(may === 'yes' ? 'Need a second pair of hands? Invite a colleague: day, time, what to do and the pay. They answer “Yes” or “Can’t make it”.' : CANNOT[may])}
        {may === 'license' && <> <Link href="/friends/invite">{tr('What you can do')} →</Link></>}</span>}
      {may === 'yes' && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} href="/friends/invite">+ {tr('Invite to a job')}</Link>}
      {past.length > 0 && <details className="fr-old"><summary className="sm">{tr('Past invites')} ({past.length})</summary><div className="list" style={{ gap: 8, marginTop: 8 }}>{past.map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}</div></details>}
    </div>
  );
}
