import Link from 'next/link';
import type { T } from '@/lib/i18n-base';
import { inviteState, inviteWhen, type InviteWith } from '@/lib/job-invites';

/** One job invite as a line that opens its page: who, when and where, what to do, and what it is at now. */
export function InviteLine({ v, tr }: { v: InviteWith; tr: T }) {
  const st = inviteState(v, v.mine, v.name, tr);
  return (
    <Link className={`inv-line${!v.mine && v.status === 'asked' && st.tone === 'p' ? ' hot' : ''}`} href={`/friends/job/${v.id}`}>
      <span><b>{v.mine ? tr('You invited {name}', { name: v.name }) : tr('{name} invites you', { name: v.name })}</b> <span className={`badge ${st.tone}`}>{st.text}</span></span>
      <span className="sm">{inviteWhen(v, tr)} · {v.city}</span>
      <span className="mu sm inv-task">{v.task}</span>
    </Link>
  );
}
/** Job invites on the Friends tab: the ones that wait for my answer first, then by day; the closed ones folded. */
export default function JobInvites({ open, past, tr }: { open: InviteWith[]; past: InviteWith[]; tr: T }) {
  const wait = open.filter((v) => !v.mine && v.status === 'asked');
  return (
    <div className={`card fr-box${wait.length ? ' pulse-green' : ''}`} id="jobs" style={{ scrollMarginTop: 90 }}>
      <h2 className="fr-h">🗓 {tr('Job invites')} {wait.length > 0 && <span className="badge ok">{wait.length}</span>}</h2>
      {[...wait, ...open.filter((v) => !wait.includes(v))].map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}
      {!open.length && <span className="mu sm">{tr('Need a second pair of hands? Invite a colleague: day, time, what to do and the pay. They answer “Yes” or “Can’t make it”.')}</span>}
      <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} href="/friends/invite">+ {tr('Invite to a job')}</Link>
      {past.length > 0 && <details className="fr-old"><summary className="sm">{tr('Past invites')} ({past.length})</summary><div className="list" style={{ gap: 8, marginTop: 8 }}>{past.map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}</div></details>}
    </div>
  );
}
