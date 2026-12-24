import LicenseTag from './LicenseTag';
import Link from 'next/link';
import { deletePost, togglePin } from '@/app/social/actions';
import { TRADES, type Trade } from '@/lib/catalog';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import { POST_TAGS, type PostView } from '@/lib/social';
import { dateLabel } from '@/lib/time';
import ConfirmStep from './ConfirmStep';
import Figure from './Figure';
import PhotoGrid from './PhotoGrid';
import LikeButton from './LikeButton';
import ReportLink from './ReportLink';
import Comments from './Comments';
import { supabaseServer } from '@/lib/supabase/server';
import { isLive } from '@/lib/supabase/config';

export default async function PostCard({ p, tr, lang, mine, meId = null, admin, path = '/feed', full }: { p: PostView; tr: T; lang: Lang; mine?: boolean; meId?: string | null; /** the owner of the site: "Remove" instead of "Report" */ admin?: boolean; path?: string; full?: boolean }) {
  // the pro sees how many people asked them after seeing this work
  const asked = mine && isLive() ? (await (await supabaseServer()).from('work_requests').select('id', { count: 'exact', head: true }).eq('post_id', p.id)).count ?? 0 : 0;
  return (
    <article className="card post" id={`post-${p.id}`} style={{ ['--acc' as string]: p.pro.accent }}>
      <header className="post-head">
        <Link href={`/${p.pro.slug}`} className="post-ava"><Figure name={p.pro.name} accent={p.pro.accent} photo={p.pro.photoUrl} /></Link>
        <span><Link href={`/${p.pro.slug}`}><b>{p.pro.name}</b></Link><br /><span className="mu xs">{tr(TRADES[p.pro.trade as Trade]?.name ?? '')} · {dateLabel(p.createdAt, lang)}{!mine && <> · <ReportLink what="post" id={p.id} tr={tr} admin={admin} /></>}</span><br /><LicenseTag license={p.pro.license} state={p.pro.licenseState} company={p.pro.licenseCo} tr={tr} className="lic-tag xs" /></span>
        <span className="chips" style={{ marginLeft: 'auto', alignSelf: 'flex-start' }}>{p.tag === 'work' && <span className="badge n" title={tr('Posted by the pro. Not a review and not tied to a NovaFides order.')}>{tr('Added by the pro')}</span>}{p.audience === 'friends' && <span className="badge n" title={tr('Only your pro friends see this')}>🔒 {tr('Friends only')}</span>}{p.pinned && <span className="badge cu">📌 {tr('Pinned')}</span>}<span className={`badge ${p.tag === 'partner' ? 'p' : 'n'}`}>{tr(POST_TAGS[p.tag])}</span></span>
      </header>
      {p.body && <p lang="en" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.body}</p>}
      {/* In the feed a photo opens this work's own page (all its photos, comments, "I have the same"), not the bare image file. */}
      <PhotoGrid photos={p.photos} tr={tr} href={full ? undefined : `/feed/${p.id}`} />
      <footer className="chips" style={{ alignItems: 'center' }}>
        <LikeButton postId={p.id} liked={p.liked} count={p.likes} />
        <Link className="btn ghost sm" href={`/feed/${p.id}`}>💬 {p.comments.length}</Link>
        {!mine && p.audience !== 'friends' && path !== '/friends' && <Link className="btn sm same" href={`/book?pro=${p.pro.slug}&estimate=1&ref=post:${p.id}`}>🙋 {tr('I have the same')}</Link>}
        {mine && asked > 0 && <span className="badge cu">🙋 {nForm(asked, lang, FORMS.workAsks)}</span>}
        {mine && p.audience !== 'friends' && <form action={togglePin}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="on" value={p.pinned ? '0' : '1'} /><button className="btn ghost sm">📌 {tr(p.pinned ? 'Unpin' : 'Pin to my page')}</button></form>}
        {mine && <ConfirmStep action={deletePost} fields={{ id: p.id, path }} label={tr('Delete')} ask={tr('Delete this post?')} note={tr('Its photos, comments and likes go too. This cannot be undone.')} yes={tr('Yes, delete')} className="btn ghost sm" />}
      </footer>
      <Comments postId={p.id} items={p.comments} meId={meId} admin={admin} isPostOwner={Boolean(mine)} tr={tr} lang={lang} path={path} limit={full ? undefined : 3} />
    </article>
  );
}
