import LicenseTag from './LicenseTag';
import Link from 'next/link';
import { deletePost, togglePin } from '@/app/social/actions';
import { tradeLabel, type Trade } from '@/lib/catalog';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import { POST_TAGS, type PostView } from '@/lib/social';
import { textLang } from '@/lib/text-lang';
import ActionForm from './ActionForm';
import Ago from './Ago';
import ConfirmStep from './ConfirmStep';
import Figure from './Figure';
import PhotoGrid from './PhotoGrid';
import LikeButton from './LikeButton';
import ReportLink from './ReportLink';
import Comments from './Comments';

/** In a list: the post, its photos and the number of comments; they are read and written on the post's own page (`full`).
 *  `tools`: pin and delete stand on one's own posts there too (My posts, my own page), not in the feed.
 *  `asked`: how many people asked for the same after seeing this work (askedAfter), told to its pro where the tools are. */
export default function PostCard({ p, tr, lang, mine, meId = null, admin, path = '/feed', hiring = false, full, tools = full, asked = 0 }: { p: PostView; tr: T; lang: Lang; mine?: boolean; meId?: string | null; /** the owner of the site: "Remove" instead of "Report" */ admin?: boolean; path?: string; hiring?: boolean; full?: boolean; tools?: boolean; asked?: number }) {
  const marked = p.audience === 'friends' || p.pinned || p.tag !== 'work';
  return (
    <article className="card post" id={`post-${p.id}`} style={{ ['--acc' as string]: p.pro.accent }}>
      <header className="post-head">
        <Link href={`/${p.pro.slug}`} className="post-ava"><Figure name={p.pro.name} accent={p.pro.accent} photo={p.pro.photoUrl} /></Link>
        {/* who and when, then what they are: the same first line as in the Lounge */}
        <span><Link href={`/${p.pro.slug}`}><b>{p.pro.name}</b></Link> <span className="mu xs">· {full ? <Ago at={p.createdAt} lang={lang} /> : <Link className="tap ago" href={`/feed/${p.id}`}><Ago at={p.createdAt} lang={lang} /></Link>}{!mine && <> · <ReportLink what="post" id={p.id} tr={tr} admin={admin} /></>}</span>
          <br /><span className="mu xs">{tr(tradeLabel({ trade: p.pro.trade as Trade, customTrade: p.pro.customTrade }))}{p.pro.area && ` · ${p.pro.area}`} · </span><LicenseTag license={p.pro.license} state={p.pro.licenseState} company={p.pro.licenseCo} tr={tr} className="lic-tag xs" /></span>
        {/* only what is not a usual finished work is marked: a tip, a friends-only post, a pinned one */}
        {marked && <span className="chips post-marks">{p.audience === 'friends' && <span className="badge n" title={tr('Only your pro friends see this')}>🔒 {tr('Friends only')}</span>}{p.pinned && <span className="badge cu">📌 {tr('Pinned')}</span>}{p.tag !== 'work' && <span className={`badge ${p.tag === 'partner' ? 'p' : 'n'}`}>{tr(POST_TAGS[p.tag])}</span>}</span>}
      </header>
      {p.body && <p lang={textLang(p.body)} style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.body}</p>}
      {/* In the feed a photo opens this work's own page (all its photos, comments, "I have the same"), not the bare image file. */}
      {p.photos.length > 0 && <div className="ph-by"><PhotoGrid photos={p.photos} tr={tr} href={full ? undefined : `/feed/${p.id}`} />
        {p.tag === 'work' && p.audience !== 'friends' && <span className="ph-mark xs" title={tr('Posted by the pro. Not a review and not tied to a NovaFides order.')}>{tr('Added by the pro')}</span>}</div>}
      <footer className="chips" style={{ alignItems: 'center' }}>
        <LikeButton postId={p.id} liked={p.liked} count={p.likes} />
        {!full && <Link className="btn ghost sm" href={`/feed/${p.id}#comments`} aria-label={p.commentCount ? nForm(p.commentCount, lang, FORMS.comments) : tr('Write a comment…')}>💬 {p.commentCount || tr('Comment')}</Link>}
        {hiring && !mine && p.audience !== 'friends' && path !== '/friends' && <Link className="btn sm same" href={`/book?pro=${p.pro.slug}&estimate=1&ref=post:${p.id}`}>🙋 {tr('I have the same')}</Link>}
        {mine && asked > 0 && <span className="badge cu">🙋 {nForm(asked, lang, FORMS.workAsks)}</span>}
        {/* (three posts can be pinned: the fourth one is refused in words beside the button) */}
        {mine && tools && p.audience !== 'friends' && <ActionForm action={togglePin} className="pin-form"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="on" value={p.pinned ? '0' : '1'} /><button className="btn ghost sm">📌 {tr(p.pinned ? 'Unpin' : 'Pin to my page')}</button></ActionForm>}
        {mine && tools && <ConfirmStep act={deletePost} fields={{ id: p.id, path }} label={tr('Delete')} ask={tr('Delete this post?')} note={tr('Its photos, comments and likes go too. This cannot be undone.')} yes={tr('Yes, delete')} className="btn ghost sm" />}
      </footer>
      {full && <Comments postId={p.id} items={p.comments} meId={meId} admin={admin} isPostOwner={Boolean(mine && tools)} tr={tr} lang={lang} path={path} />}
    </article>
  );
}
