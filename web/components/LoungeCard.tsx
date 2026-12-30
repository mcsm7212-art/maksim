import Link from 'next/link';
import SectionIcon from './SectionIcon';
import style from '@/app/lounge/network.module.css';
import { ideaStatus, ideaVote, loungeDelete, loungeFound } from '@/app/community/actions';
import { openChat } from '@/app/messages/actions';
import type { Me } from '@/lib/auth';
import { TRADES, type Trade } from '@/lib/catalog';
import { loungeOpen, type LoungePost } from '@/lib/community';
import { callName } from '@/lib/display-name';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import { shortDay } from '@/lib/time';
import ActionForm from './ActionForm';
import Ago from './Ago';
import ConfirmStep from './ConfirmStep';
import NoMessages from './NoMessages';
import PhotoGrid from './PhotoGrid';
import Press from './Press';
import ReportLink from './ReportLink';
import { textLang } from '@/lib/text-lang';

export const LOUNGE_KINDS = { talk: 'Talk shop', help: 'Need a hand', handoff: 'Passing a job', idea: 'Ideas for the site' } as const;
export const TOPIC_ICON = { talk: 'chat', help: 'help', handoff: 'share', idea: 'idea' } as const;
const STATUS = { planned: 'Planned', done: 'Done', later: 'Later' } as const;

/** A post of the Pro Lounge. In the list: the post and how many replied; on its own page (`full`) the replies and the form
 *  stand under it (children), and there it can be deleted. `closed`: its writer takes no messages from me. */
export default function LoungeCard({ p, me, tr, lang, closed, full, children }: { p: LoungePost; me: Me | null; tr: T; lang: Lang; closed?: boolean; full?: boolean; children?: React.ReactNode }) {
  const mine = p.proId === me?.id, admin = me?.role === 'admin', page = `/lounge/${p.id}`;
  return (
    <article className="card lpost">
      <div className={style.byline}>
        <span className={style.avatar} aria-hidden>{(p.name ?? '').trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join('')}</span>
        <span>
          {p.slug ? <Link className="tap" href={`/${p.slug}`}><b>{p.name}</b></Link> : <b>{p.name}</b>}
          <span className="mu xs"> · {full ? <Ago at={p.createdAt} lang={lang} /> : <Link className="tap ago" href={page}><Ago at={p.createdAt} lang={lang} /></Link>}{!mine && <> · <ReportLink what="lounge" id={p.id} tr={tr} admin={admin} /></>}</span>
          <span className={`kind ${p.kind} ${style.topic}`}>
            <SectionIcon name={TOPIC_ICON[p.kind]} size={15} />
            <span>{tr(LOUNGE_KINDS[p.kind])}{p.trade && TRADES[p.trade as Trade] ? ` · ${tr(TRADES[p.trade as Trade].name)}` : ''}{p.city ? ` · ${p.city}` : ''}{p.needOn && ` · ${shortDay(p.needOn, lang)}`}{p.ideaStatus && <b className={`idea-st ${p.ideaStatus}`}> · {tr(STATUS[p.ideaStatus])}</b>}</span>
          </span>
        </span>
      </div>
      {!loungeOpen(p) && <span><span className={`badge ${p.foundAt ? 'ok' : 'n'}`}>{p.foundAt ? `✓ ${tr(p.kind === 'handoff' ? 'Already passed' : 'Already found')}` : tr('The day has passed')}</span></span>}
      <p className="user-text" lang={textLang(p.body)}>{p.body}</p>
      <PhotoGrid photos={p.photos} tr={tr} {...(full ? {} : { href: page })} />
      <div className="chips" style={{ alignItems: 'center' }}>
        {!full && <Link className="btn ghost sm" href={`${page}#replies`}><SectionIcon name="chat" size={16} />{p.replyCount ? nForm(p.replyCount, lang, FORMS.replies) : tr('Reply…').replace('…', '')}</Link>}
        {p.kind === 'idea' && (me?.pro?.status === 'verified'
          ? <ActionForm action={ideaVote} className="vote-form"><input type="hidden" name="id" value={p.id} />{p.voted && <input type="hidden" name="off" value="1" />}<button className="btn ghost sm vote" aria-pressed={p.voted}><SectionIcon name="idea" size={16} />{tr('I want this too')} · <b>{p.votes}</b></button></ActionForm>
          : <span className="chip">▲ <b>{p.votes}</b></span>)}
        {full && p.kind === 'idea' && admin && (['planned', 'done', 'later'] as const).map((s) => (
          <ActionForm key={s} action={ideaStatus} className="vote-form"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value={p.ideaStatus === s ? '' : s} /><button className="btn ghost sm" aria-pressed={p.ideaStatus === s}>{tr(STATUS[s])}</button></ActionForm>))}
        {p.slug && !mine && (closed ? <NoMessages tr={tr} /> : <Press action={openChat} nav><input type="hidden" name="pro" value={p.slug} /><button className="btn ghost sm" aria-label={`${tr('Message')}: ${p.name}`}><SectionIcon name="mail" size={16} />{full ? tr('Message {name}', { name: callName(p.name) }) : tr('Message')}</button></Press>)}
        {mine && (p.kind === 'help' || p.kind === 'handoff') && <ActionForm action={loungeFound}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="found" value={p.foundAt ? '0' : '1'} />
          <button className="btn ghost sm">{p.foundAt ? tr('Still looking') : `✓ ${tr(p.kind === 'handoff' ? 'Already passed' : 'Already found')}`}</button></ActionForm>}
        {mine && full && <ConfirmStep act={loungeDelete} fields={{ id: p.id }} label={tr('Delete')} ask={tr('Delete this post?')} note={tr('The replies go too. This cannot be undone.')} yes={tr('Yes, delete')} className="btn ghost sm" />}
      </div>
      {children}
    </article>
  );
}
