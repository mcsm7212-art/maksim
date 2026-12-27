import 'server-only';
import { refused } from './lost';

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
