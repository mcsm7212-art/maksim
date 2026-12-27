import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Ago from '@/components/Ago';
import ConfirmStep from '@/components/ConfirmStep';
import LoungeCard, { LOUNGE_KINDS } from '@/components/LoungeCard';
import OpenText from '@/components/OpenText';
import ReportLink from '@/components/ReportLink';
import RulesLine from '@/components/RulesLine';
import { loungeDelete, loungeReply } from '@/app/community/actions';
import { getMe } from '@/lib/auth';
import { loungeOne, loungeOpen } from '@/lib/community';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { mayInvite } from '@/lib/job-invites';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { closedToMe } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const generateMetadata = titled('Pro Lounge');
export const dynamic = 'force-dynamic';

/** One post of the Pro Lounge with its replies. */
export default async function LoungeRecord({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; if (!isLive()) notFound();
  const [tr, lang, me] = await Promise.all([getT(), getLang(), getMe()]);
  if (!me) redirect(`/login?next=${encodeURIComponent(`/lounge/${id}`)}`);
  const pro = me.pro?.status === 'verified', admin = me.role === 'admin';
  if (!pro && !admin) redirect('/lounge'); // it says there what the Lounge is and when it opens
  const sb = await supabaseServer(), link = `/lounge?id=${id}`, notes = await notesTo(sb, me.id, link); // the address the notes carry (0100)
  const [p, may] = await Promise.all([loungeOne(id, me.id), pro ? mayInvite(me.id) : null]);
  await notesSeen(sb, link, notes); // read, now that the post has come (or is gone)
  const top = <div className="eyebrow"><Link className="tap" href="/lounge">← {tr('Pro Lounge')}</Link></div>;
  if (!p) return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>{top}
      <h1 className="pt">{tr('This post is no longer here')}</h1>
      <p className="mu">{tr('It was deleted or removed.')}</p>
      <p><Link className="btn" href="/lounge">{tr('Pro Lounge')}</Link></p>
    </div></section>);
  const mine = p.proId === me.id;
  // who takes no messages, and, of the pros who answered my own request for a hand, who takes no invites
  const { chat: closed, mate: noInvite } = await closedToMe([...new Set([p.proId, ...(p.kind === 'help' && mine ? p.replies.map((r) => r.proId) : [])])]);
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 760 }}>{top}
      <h1 className="pt rec-h">{tr(LOUNGE_KINDS[p.kind])} · {p.name}</h1>
      <LoungeCard p={p} me={me} tr={tr} lang={lang} closed={closed.has(p.proId)} full>
        <div className="lreplies" id="replies">
          <h2 className="h3">{p.replies.length ? nForm(p.replies.length, lang, FORMS.replies) : tr('No replies yet')}</h2>
          {p.replies.map((r, i) => (
            <div key={r.id} id={`r-${r.id}`} className="cmt"><span>{r.slug ? <Link className="tap" href={`/${r.slug}`}><b>{r.name}</b></Link> : <b>{r.name}</b>} <span className="user-text">{r.body}</span></span>
              <span className="mu2 xs"><Ago at={r.createdAt} lang={lang} />{r.proId === me.id && <> · <ConfirmStep act={loungeDelete} fields={{ reply: String(r.id) }} label={tr('Delete')} ask={tr('Delete this reply?')} yes={tr('Yes, delete')} className="linkbtn" /></>}
                {/* my own request for a hand: whoever answered can be invited right here, with the day and the words filled in */}
                {p.kind === 'help' && mine && may === 'yes' && r.proId !== me.id && r.slug && loungeOpen(p) && p.replies.findIndex((x) => x.proId === r.proId) === i && !noInvite.has(r.proId) && <> · <Link className="tap" href={`/friends/invite?to=${r.slug}&post=${p.id}`}>🗓 {tr('Invite to this job')}</Link></>}
                {r.proId !== me.id && <> · <ReportLink what="reply" id={r.id} tr={tr} admin={admin} /></>}</span></div>
          ))}
          {pro && <ActionForm action={loungeReply} draft={`lr_${p.id}`} className="cmt-form"><input type="hidden" name="post" value={p.id} />
            <input className="inp" name="body" maxLength={1000} required placeholder={tr('Reply…')} aria-label={tr('Reply…')} /><button className="btn sm">{tr('Send')}</button><OpenText quiet /></ActionForm>}
        </div>
      </LoungeCard>
      <RulesLine tr={tr} />
    </div></section>
  );
}
