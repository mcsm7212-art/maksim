import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import PostCard from '@/components/PostCard';
import RulesLine from '@/components/RulesLine';
import { getMe } from '@/lib/auth';
import { getLang, getT } from '@/lib/i18n';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { mediumOf } from '@/lib/photo-info';
import { askedAfter, POST_TAGS, postById } from '@/lib/social';
import { supabaseServer } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };
/** First the person's notes that lead here, then the post, once for the tab's title and the page: a comment written while the page
 *  opens keeps its note. */
const load = cache(async (id: string) => {
  const me = await getMe(), sb = me && await supabaseServer(), notes = sb ? await notesTo(sb, me.id, `/feed/${id}`) : [];
  return { me, sb, notes, p: await postById(id) };
});

/** The tab and a shared link: the first words of the post and its pro, with the first photo. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { p } = await load((await params).id); if (!p) notFound();
  const line = p.body.trim().split('\n')[0], words = line.length > 60 ? `${line.slice(0, 60).replace(/\s+\S*$/, '')}…` : line;
  const title = `${words || (await getT())(POST_TAGS[p.tag])} · ${p.pro.name}`, description = (p.body.trim() || title).replace(/\s+/g, ' ').slice(0, 300);
  if (p.audience === 'friends') return { title, robots: { index: false } };
  return { title, description, openGraph: { type: 'article', title, description, images: [p.photos[0] ? mediumOf(p.photos[0]) ?? p.photos[0] : '/og.png'] } };
}

/** One post with all its photos and comments. */
export default async function PostPage({ params }: Props) {
  const { id } = await params; const [{ me, sb, notes, p }, tr, lang] = await Promise.all([load(id), getT(), getLang()]);
  if (sb) await notesSeen(sb, `/feed/${id}`, notes); // the notes that lead here are read, also when it is gone
  if (!p) notFound();
  const friends = p.audience === 'friends', mine = p.pro.id === me?.id;
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 680 }}>
      <div className="eyebrow">{friends ? <Link className="tap" href="/friends">← {tr('My pro friends')}</Link> : <Link className="tap" href="/feed">← {tr('Work & tips')}</Link>}</div>
      <h1 className="pt rec-h">{friends && p.tag === 'work' ? tr('For friends') : tr(POST_TAGS[p.tag])} · {p.pro.name}</h1>
      <PostCard p={p} tr={tr} lang={lang} mine={mine} meId={me?.id ?? null} admin={me?.role === 'admin'} path={`/feed/${p.id}`} full asked={mine ? (await askedAfter([p.id])).get(p.id) : 0} />
      <RulesLine tr={tr} />
    </div></section>
  );
}
