import Link from 'next/link';
import { markRead } from '@/app/account/actions';
import ActionForm from './ActionForm';
import Ago from './Ago';
import { FORMS, nForm } from '@/lib/i18n-base';
import type { Lang, T } from '@/lib/i18n-core';
import { hiddenText, noteText } from '@/lib/notes';

export type Note = { id: number; body: string; link: string | null; read_at: string | null; created_at: string };

/** One notification: it opens its page and counts as read there (/account/notifications/<id>). `hide`: "Hide amounts" is on. */
export function NoteLine({ n, hide, tr, lang }: { n: Note; hide: boolean; tr: T; lang: Lang }) {
  const said = noteText(n.body, tr, lang), text = hide ? hiddenText(n.body, said) : said;
  return (
    <li className={n.read_at ? 'mu sm' : 'sm'}>
      {n.link?.startsWith('/') ? <a href={`/account/notifications/${n.id}`}>{text}</a> : text}
      {!n.read_at && <span className="sr-only"> ({tr('unread')})</span>} <span className="mu2 xs">· <Ago at={n.created_at} lang={lang} /></span>
    </li>
  );
}

/** The newest notifications in the account, with the exact number of unread ones and a link to all of them. */
export default function NotesBox({ notes, unread, open, hide, tr, lang }: { notes: Note[]; unread: number; open: boolean; hide: boolean; tr: T; lang: Lang }) {
  if (!notes.length) return null;
  return (
    <details className={`card formcard notes-box${unread > 0 ? ' lit' : ''}`} open={open}>
      <summary>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}><b className="di-h"><img className="di" src="/icons/desk/bell.webp" alt="" width={44} height={30} />{tr('Notifications')} {unread > 0 && <span className="badge cu">{nForm(unread, lang, FORMS.fresh)}</span>}</b>
          </div>
      </summary>
      {/* the button sits below the summary, not inside it: a button inside the summary is a control inside a control */}
      {unread > 0 && <ActionForm action={markRead} className="chips"><button className="btn ghost sm">{tr('Mark all as read')}</button></ActionForm>}
      <ul className="note-list">{notes.map((n) => <NoteLine key={n.id} n={n} hide={hide} tr={tr} lang={lang} />)}</ul>
      <Link href="/account/notifications" className="sm">{tr('All notifications')} →</Link>
    </details>
  );
}
