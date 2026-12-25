import type { supabaseServer } from './supabase/server';

type Sb = Awaited<ReturnType<typeof supabaseServer>>;
/** The person's unread notes that lead to this page ("#rate" and other parts of it too). Ask for them BEFORE the page reads its
 *  content and mark them with notesSeen AFTER it came: a database that fails in between leaves them unread, and a message
 *  written while the page was opening keeps its note. */
export async function notesTo(sb: Sb, uid: string, link: string): Promise<number[]> {
  const { data } = await sb.from('notifications').select('id').eq('user_id', uid).is('read_at', null).or(`link.eq."${link}",link.like."${link}#*"`).limit(500);
  return (data ?? []).map((n) => Number(n.id));
}
export async function notesSeen(sb: Sb, link: string, ids: number[]): Promise<void> {
  // through the database's function, which waits its turn with a manager's removal (0080, Codex Part 6 reviews 21, 22)
  if (ids.length) await sb.rpc('mark_notes_read', { p_link: link, ids });
}
