/* eslint-disable @next/next/no-img-element */
import LicenseTag from './LicenseTag';
import Link from 'next/link';
import { deletePost, togglePin } from '@/app/social/actions';
import { TRADES, type Trade } from '@/lib/catalog';
import type { T } from '@/lib/i18n-core';
import { POST_TAGS, type PostView } from '@/lib/social';
import { dateLabel } from '@/lib/time';
import Figure from './Figure';
import LikeButton from './LikeButton';
import Comments from './Comments';
import { supabaseServer } from '@/lib/supabase/server';
import { isLive } from '@/lib/supabase/config';

export default async function PostCard({ p, tr, lang, mine, meId = null, path = '/feed', full }: { p: PostView; tr: T; lang: string; mine?: boolean; meId?: string | null; path?: string; full?: boolean }) {
  // the pro sees how many people asked them after seeing this work
  const asked = mine && isLive() ? (await (await supabaseServer()).from('work_requests').select('id', { count: 'exact', head: true }).eq('post_id', p.id)).count ?? 0 : 0;
  return (
    <article className="card post" id={`post-${p.id}`} style={{ ['--acc' as string]: p.pro.accent }}>
      <header className="post-head">
        <Link href={`/${p.pro.slug}`} className="post-ava"><Figure name={p.pro.name} accent={p.pro.accent} photo={p.pro.photoUrl} /></Link>
        <span><Link href={`/${p.pro.slug}`}><b>{p.pro.name}</b></Link><br /><span className="mu xs">{tr(TRADES[p.pro.trade as Trade]?.name ?? '')} · {dateLabel(p.createdAt, lang)}</span><br /><LicenseTag license={p.pro.license} company={p.pro.licenseCo} tr={tr} className="lic-tag xs" /></span>
        <span className="chips" style={{ marginLeft: 'auto', alignSelf: 'flex-start' }}>{p.tag === 'work' && <span className="badge n" title={tr('Posted by the pro. Not a review and not tied to a NovaFides order.')}>{tr('Added by the pro')}</span>}{p.audience === 'friends' && <span className="badge n" title={tr('Only your pro friends see this')}>🔒 {tr('Friends only')}</span>}{p.pinned && <span className="badge cu">📌 {tr('Pinned')}</span>}<span className={`badge ${p.tag === 'partner' ? 'p' : 'n'}`}>{tr(POST_TAGS[p.tag])}</span></span>
      </header>
      {p.body && <p lang="en" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.body}</p>}
      {p.photos.length > 0 && <div className={`post-photos n${Math.min(p.photos.length, 4)}`}>{p.photos.slice(0, 4).map((u) => full
        ? <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={u} alt="" loading="lazy" /></a>
        // In the feed a photo opens this work's own page (comments, "I have the same"), not the bare image file.
        : <Link key={u} href={`/feed/${p.id}`} aria-label={tr('Open this work')}><img src={u} alt="" loading="lazy" /></Link>)}</div>}
      <footer className="chips" style={{ alignItems: 'center' }}>
        <LikeButton postId={p.id} liked={p.liked} count={p.likes} />
        <Link className="btn ghost sm" href={`/feed/${p.id}`}>💬 {p.comments.length}</Link>
        {!mine && p.audience !== 'friends' && path !== '/friends' && <Link className="btn sm same" href={`/book?pro=${p.pro.slug}&estimate=1&ref=post:${p.id}`}>🙋 {tr('I have the same')}</Link>}
        {mine && asked > 0 && <span className="badge cu">🙋 {tr('{n} requests from this work', { n: asked })}</span>}
        {mine && p.audience !== 'friends' && <form action={togglePin}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="on" value={p.pinned ? '0' : '1'} /><button className="btn ghost sm">📌 {tr(p.pinned ? 'Unpin' : 'Pin to my page')}</button></form>}
        {mine && <form action={deletePost}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm">{tr('Delete')}</button></form>}
      </footer>
      <Comments postId={p.id} items={p.comments} meId={meId} isPostOwner={Boolean(mine)} tr={tr} lang={lang} path={path} limit={full ? undefined : 3} />
    </article>
  );
}
