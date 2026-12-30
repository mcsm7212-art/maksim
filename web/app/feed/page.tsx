import Link from 'next/link';
import Fold from '@/components/Fold';
import MoreLink from '@/components/MoreLink';
import SectionIcon from '@/components/SectionIcon';
import PostCard from '@/components/PostCard';
import PostForm from '@/components/PostForm';
import ProjectCard from '@/components/ProjectCard';
import RulesLine from '@/components/RulesLine';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import { getLang, getT, titled } from '@/lib/i18n';
import { cut, howMany, moreHref } from '@/lib/more';
import { listProjects } from '@/lib/projects';
import { feed, mySaves, POST_TAGS, type PostTag } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';

export const generateMetadata = titled('Work & tips');
export const dynamic = 'force-dynamic';

/** Finished jobs and advice of checked pros, and clients' projects their pros confirmed. Ten at a time; comments are read
 *  and written on each record's own page. */
export default async function Feed({ searchParams }: { searchParams: Promise<{ tab?: string; tag?: string; n?: string; new?: string }> }) {
  const tr = await getT(); const lang = await getLang(); const me = await getMe();
  const sp = await searchParams; const n = howMany(sp.n);
  const kind = await navKind(me), pro = kind === 'pro' && me?.pro;
  const hiring = kind === 'client' || kind === 'guest';
  const tab = sp.tab === 'following' && kind === 'client' ? 'following' : 'discover';
  const tag = tab !== 'following' && sp.tag && Object.hasOwn(POST_TAGS, sp.tag) ? (sp.tag as PostTag) : null; // My pros: everything they and their clients posted
  // Client projects (confirmed by the pro) appear among the posts, newest first; with a tag filter only posts are shown.
  const savedIds = tab === 'following' ? [...(await mySaves()).entries()].filter(([, v]) => v === 'saved').map(([k]) => k) : undefined;
  const [posts, projects] = await Promise.all([feed(tab, n + 1, tag), tag ? [] : listProjects({ proIds: savedIds, limit: n + 1 })]);
  const items: { at: string; post?: (typeof posts)[number]; project?: (typeof projects)[number] }[] = [...posts.map((p) => ({ at: p.createdAt, post: p })), ...projects.map((p) => ({ at: p.createdAt, project: p }))].sort((a, b) => b.at.localeCompare(a.at));
  const { list, more } = cut(items, n); const following = tab === 'following';
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 680 }}>
      <div className="eyebrow">{tr('Real work from real pros')}</div>
      <h1 className="pt">{tr('Work & tips')}</h1>
      {kind !== 'company' && <p className="mu soc-why">{tr(pro ? 'Show what you finished and what you learned: clients find you by it.' : 'Finished jobs and advice from local pros. See a job like yours? Write to the same pro.')}</p>}
      {!isLive() && <p className="note">{tr('Demo mode: the feed turns on when the database is connected.')}</p>}
      {pro && <Fold label={tr('Share your work')} id="new" open={sp.new === '1'}><PostForm waits={pro.status !== 'verified'} /></Fold>}
      {kind === 'client' && me && !me.pro && <p className="soc-in"><Link className="btn" href="/projects/new"><SectionIcon name="photo" size={16} /> {tr('Share a project')}</Link> <span className="mu xs">{tr('Show finished work in your home and tag the pro.')}</span></p>}
      <nav className="chips social-strip" style={{ margin: '14px 0' }} aria-label={tr('Which posts')}>
        <Link className="chip" aria-current={!following && !tag ? 'true' : undefined} href="/feed"><SectionIcon name="feed" />{tr('All')}</Link>
        {(['work', 'tip'] as const).map((k) => <Link key={k} className="chip" aria-current={!following && tag === k ? 'true' : undefined} href={`/feed?tag=${k}`}><SectionIcon name={k === 'tip' ? 'idea' : 'tools'} />{tr(k === 'tip' ? 'Tips' : POST_TAGS[k])}</Link>)}
        {kind === 'client' && <Link className="chip" aria-current={following ? 'true' : undefined} href="/feed?tab=following"><SectionIcon name="heart" />{tr('My pros')}</Link>}
      </nav>
      <div className="list" id="records">
        {list.map((it) => it.post ? <PostCard hiring={hiring} key={it.post.id} p={it.post} tr={tr} lang={lang} mine={it.post.pro.id === me?.id} meId={me?.id ?? null} admin={me?.role === 'admin'} /> : it.project ? <ProjectCard key={it.project.id} p={it.project} tr={tr} lang={lang} meId={me?.id ?? null} admin={me?.role === 'admin'} /> : null)}
        {isLive() && !list.length && <div className="card empty">{following
          ? savedIds!.length ? <>{tr('Your saved pros have not posted yet. Their new work will show up here.')} <Link href="/my-pros">{tr('My pros')}</Link> · <Link href="/feed">{tr('All')}</Link></>
            : <>{tr('Save pros with ♥ on their page and their new work will show up here.')} <Link href="/search">{tr('Find a pro')}</Link></>
          : tag ? <>{tr('No posts of this kind yet.')} <Link href="/feed">{tr('All')}</Link></>
          : <>{tr('No posts yet. Pros will share their work here.')} {pro ? <Link href="/feed?new=1">{tr('Share your work')}</Link> : hiring && <Link href="/search">{tr('Find a pro')}</Link>}</>}</div>}
      </div>
      <MoreLink href={moreHref('/feed', { tab: following ? 'following' : null, tag }, n)} more={more} n={list.length} />
      <RulesLine tr={tr} />
    </div></section>
  );
}
