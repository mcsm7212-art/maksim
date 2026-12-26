import type { supabaseServer } from './supabase/server';

type Sb = Awaited<ReturnType<typeof supabaseServer>>;
/** A note as the page found it. `times`: comments in a row are one note that counts ("3 new comments"). */
export type NoteTo = { id: number; times: number; link: string };
/** The person's unread notes that lead to this page ("#rate" and other parts of it too). Ask for them BEFORE the page reads its
 *  content and mark them with notesSeen AFTER it came: a database that fails in between leaves them unread, and a message
 *  written while the page was opening keeps its note. */
export async function notesTo(sb: Sb, uid: string, link: string): Promise<NoteTo[]> {
  const { data } = await sb.from('notifications').select('id, times, link').eq('user_id', uid).is('read_at', null).or(`link.eq."${link}",link.like."${link}#*"`).limit(500);
  return (data ?? []).map((n) => ({ id: Number(n.id), times: Number(n.times ?? 1), link: String(n.link ?? '') }));
}
export async function notesSeen(sb: Sb, link: string, notes: NoteTo[]): Promise<void> {
  // through the database's function, which waits its turn with a manager's removal (0080, Codex Part 6 reviews 21, 22); a note
  // that has counted one more since the page asked for it stays unread (0111)
  if (notes.length) await sb.rpc('mark_notes_read', { p_link: link, ids: notes.map((n) => n.id), counts: notes.map((n) => n.times) });
}
/** The two lists of clients' projects: the one a pro is asked about, and the author's own page. */
const PROJECTS = /^(\/account\/projects|\/client\/[0-9a-f-]{36})(?:#p-([0-9a-f-]{36}))?$/;
/** Such a page marks its notes itself, once the project stands there: a tap on the note leaves that to it. */
export const marksItself = (link: string) => PROJECTS.test(link);
/** The address that opens a note. A project is named in the query too (what stands after "#" never reaches the server), so its
 *  page shows that one also when it stands further down than the list begins. */
export const noteHref = (link: string) => link.replace(PROJECTS, (all, page, id) => (id ? `${page}?p=${id}#p-${id}` : all));
/** A list that shows its records in parts: the notes about records that are not on the page yet ("…#p-<id>" in `later`) wait.
 *  A note without a place in its link is about the list itself: it waits until the whole list stands there. */
export const notesShown = (notes: NoteTo[], later: Set<string>) => notes.filter((n) => { const id = n.link.split('#p-')[1]; return id ? !later.has(id) : !later.size; });
