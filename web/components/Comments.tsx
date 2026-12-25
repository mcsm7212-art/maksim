import Link from 'next/link';
import { addComment, deleteComment } from '@/app/social/actions';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import type { CommentView } from '@/lib/social';
import ActionForm from './ActionForm';
import Ago from './Ago';
import ConfirmStep from './ConfirmStep';
import OpenText from './OpenText';
import ReportLink from './ReportLink';

/** All the comments of a post, on its own page. */
export default function Comments({ postId, items, meId, admin, isPostOwner, tr, lang, path }: {
  postId: string; items: CommentView[]; meId: string | null; admin?: boolean; isPostOwner: boolean; tr: T; lang: Lang; path: string;
}) {
  return (
    <div className="comments" id="comments">
      <h2 className="h3">{items.length ? nForm(items.length, lang, FORMS.comments) : tr('No comments yet')}</h2>
      {items.map((c) => (
        <div key={c.id} id={`c-${c.id}`} className="cmt">
          <span>{c.slug ? <Link href={`/${c.slug}`}><b>{c.name}</b></Link> : <b>{c.name}</b>} {c.slug && <span className="badge cu" style={{ fontSize: 10, padding: '0 6px' }}>{tr('Pro')}</span>} <span style={{ whiteSpace: 'pre-wrap' }}>{c.body}</span></span>
          <span className="mu2 xs"><Ago at={c.createdAt} lang={lang} />
            {(c.userId === meId || isPostOwner) && <> · <ConfirmStep action={deleteComment} fields={{ id: String(c.id), path }} label={tr('Delete')} ask={tr('Delete this comment?')} yes={tr('Yes, delete')} className="linkbtn" /></>}
            {c.userId !== meId && <> · <ReportLink what="comment" id={c.id} tr={tr} admin={admin} /></>}
          </span>
        </div>
      ))}
      {meId
        ? <ActionForm action={addComment} className="cmt-form"><input type="hidden" name="post" value={postId} /><input type="hidden" name="path" value={path} />
            <input className="inp" name="body" maxLength={500} placeholder={tr('Write a comment…')} aria-label={tr('Write a comment…')} required />
            <button className="btn ghost sm">{tr('Send')}</button><OpenText quiet /></ActionForm>
        : <Link className="xs mu tap" href={`/login?next=${encodeURIComponent(path)}`}>{tr('Sign in to comment')}</Link>}
    </div>
  );
}
