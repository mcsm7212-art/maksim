import Link from 'next/link';
import { notFound } from 'next/navigation';
import PostCard from '@/components/PostCard';
import RulesLine from '@/components/RulesLine';
import { getMe } from '@/lib/auth';
import { getLang, getT } from '@/lib/i18n';
import { askedAfter, POST_TAGS, postById } from '@/lib/social';
import { supabaseServer } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** One post with all its photos and comments. */
export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [p, me, tr, lang] = await Promise.all([postById(id), getMe(), getT(), getLang()]);
  if (!p) notFound();
  if (me) await (await supabaseServer()).rpc('mark_notes_read', { p_link: `/feed/${p.id}` }); // the notes that lead here are read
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
