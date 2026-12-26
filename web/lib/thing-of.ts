import 'server-only';
import { noteHref } from './notes-seen';
import { ourPhotos } from './photos';
import { read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import type { Thing } from './things';

export type ThingView = { what: Thing; id: string; authorId: string; author: string; slug: string | null; title: string | null; body: string; photos: string[]; link: string; createdAt: string; /** a post for friends, or a comment under one (thingSay) */ friends?: boolean };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/* eslint-disable @typescript-eslint/no-explicit-any */
/** One record of any kind, as this visitor may read it (their own rights decide); null when it is not there for them. */
export async function thingOf(what: Thing, id: string): Promise<ThingView | null> {
  const numbered = what === 'comment' || what === 'answer' || what === 'reply' || what === 'rec';
  if (!isLive() || !(numbered ? /^[1-9]\d{0,17}$/ : UUID).test(id)) return null; // "012" is not a second address of the record 12
  const sb = await supabaseServer();
  const one = async (table: string, cols: string): Promise<any> => read<any>(await sb.from(table).select(cols).eq('id', id).maybeSingle());
  const row = (r: any, x: Partial<ThingView> & { authorId: string; author: string; link: string }): ThingView | null =>
    r ? { what, id, slug: null, title: null, body: r.body ?? '', photos: ourPhotos(r.photos), createdAt: r.created_at, ...x } : null;
  if (what === 'post') { const r = await one('posts', 'body, photos, created_at, audience, pro_id, pro:pros(display_name, slug)'); return r && row(r, { authorId: r.pro_id, author: r.pro?.display_name ?? '', slug: r.pro?.slug ?? null, link: `/feed/${id}`, friends: r.audience === 'friends' }); }
  if (what === 'comment') { const r = await one('post_comments', 'body, created_at, user_id, post_id, author_name, author_slug, post:posts(audience)'); return r && row(r, { authorId: r.user_id, author: r.author_name, slug: r.author_slug, link: `/feed/${r.post_id}#c-${id}`, friends: r.post?.audience === 'friends' }); }
  if (what === 'question') { const r = await one('questions', 'title, body, photos, created_at, user_id, author_name'); return r && row(r, { authorId: r.user_id, author: r.author_name, title: r.title, link: `/questions/${id}` }); }
  if (what === 'answer') { const r = await one('answers', 'body, created_at, pro_id, question_id, author_name, pro:pros(slug)'); return r && row(r, { authorId: r.pro_id, author: r.author_name, slug: r.pro?.slug ?? null, link: `/questions/${r.question_id}#a-${id}` }); }
  if (what === 'lounge') { const r = await one('lounge_posts', 'body, photos, created_at, pro_id, author_name, author_slug'); return r && row(r, { authorId: r.pro_id, author: r.author_name, slug: r.author_slug, link: `/lounge/${id}` }); }
  if (what === 'reply') { const r = await one('lounge_replies', 'body, created_at, pro_id, post_id, author_name, author_slug'); return r && row(r, { authorId: r.pro_id, author: r.author_name, slug: r.author_slug, link: `/lounge/${r.post_id}#r-${id}` }); }
  // what neighbors wrote: read by the database's own functions, which say who may (0101); a name can stay unsaid there
  if (what === 'ask') { const r = (read(await sb.rpc('neighbor_asks_here', { p_id: id })) as any[] | null)?.[0]; return r ? row(r, { authorId: r.user_id, author: r.name, link: `/neighbors/${id}` }) : null; }
  if (what === 'rec') {
    const seen = (read(await sb.rpc('ask_recs', { p_ask: null, p_rec: Number(id) })) as any[] | null)?.[0];
    // One given by the button on a pro's page answers no question: only its writer and the owner of the site can read it.
    const r = seen ?? await one('neighbor_recs', 'user_id, pro_id, ask_id, note, created_at'); if (!r) return null;
    const pro = read(await sb.from('pros').select('display_name, slug').eq('id', r.pro_id).maybeSingle());
    const name = seen ? seen.name : read(await sb.rpc('public_name', { uid: r.user_id }));
    return row({ ...r, body: r.note }, { authorId: r.user_id ?? '', author: name ?? '', title: pro ? `👍 ${pro.display_name}` : null, link: r.ask_id ? `/neighbors/${r.ask_id}#r-${id}` : `/pro/${pro?.slug}#neighbors` });
  }
  const r = await one('client_projects', 'body, photos, created_at, client_id, author_name'); return r && row(r, { authorId: r.client_id, author: r.author_name, link: noteHref(`/client/${r.client_id}#p-${id}`) });
}
