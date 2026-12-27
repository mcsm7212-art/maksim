import 'server-only';
import { refused } from './lost';
import { extra } from './read';
import { isThing, THING_TABLE } from './things';

/** What a page that stood open still shows, and what is not there for this reader any more: its writer deleted it, the owner of the site
 *  removed it, or it was closed to them. "Please try again" would never help. The words stay in the form. */
const GONE = {
  posts: 'This post is not here any more: it was deleted, removed or closed to you.',
  lounge_posts: 'This post is not here any more: it was deleted, removed or closed to you.',
  questions: 'This question is not here any more: it was deleted, removed or closed to you.',
  answers: 'This answer is not here any more: it was deleted, removed or closed to you.',
  reviews: 'This review is not here any more: it was deleted, removed or closed to you.',
} as const;

/** The database refused a comment, a like, an answer…: because the record it belongs to is gone? Null: it stands there, or nobody knows. */
export async function goneSay(sb: any, table: keyof typeof GONE, id: string | number, e: { code?: string }): Promise<string | null> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!refused(e.code)) return null;
  const { data, error } = await sb.from(table).select('id').eq('id', id).maybeSingle();
  return !error && !data ? GONE[table] : null;
}

/** Removed records that were put back, and that this reader does not find any more ("what:id"): deleted since, unless they were removed once more or
 *  closed to the reader. `unread`: the kinds the database gave no answer about: nobody knows, so a page says neither that they stand there nor that they are gone. */
export async function goneSince(sb: any, back: { what: string; thing_id: string }[]): Promise<{ lost: Set<string>; unread: Set<string> }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const kinds = [...new Set(back.map((r) => r.what))].filter(isThing), unread = new Set<string>();
  const lost = new Set((await Promise.all(kinds.map(async (what) => {
    const ids = back.filter((r) => r.what === what).map((r) => r.thing_id), there = extra(await sb.from(THING_TABLE[what]).select('id').in('id', ids)) as { id: string | number }[] | null;
    if (!there) unread.add(what);
    return there ? ids.filter((id) => !there.some((x) => String(x.id) === id)).map((id) => `${what}:${id}`) : [];
  }))).flat());
  return { lost, unread };
}
