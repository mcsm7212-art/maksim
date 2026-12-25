import { notFound } from 'next/navigation';

type Answer<T> = { data: T; error?: { code?: string; message?: string } | null };

/** What the database answered. When it did not answer, the page says so ("This page did not load", app/error.tsx) instead of
 *  "nothing here yet" or "not found": somebody's orders, chats or profile never look gone because of one bad minute, and a
 *  search engine reads an error, not a page that does not exist. A broken id in the address (22P02) simply finds nothing, and
 *  so does a question the asker has no right to (42501: a guest, a sign-in that has just ended): the log says it, so that a
 *  forgotten grant is seen, and the page stays. */
export function read<T>({ data, error }: Answer<T>): T {
  if (error?.code === '42501') console.error(`database refused: ${error.message ?? ''}`);
  else if (error && error.code !== '22P02') throw new Error(`database: ${error.code ?? ''} ${error.message ?? ''}`.trim());
  return data;
}

/** How many there are (`head: true, count: 'exact'`): a count that did not come is no zero, so a pro with a year of jobs never
 *  looks like a new one, and "nothing to pay" is never said because of one bad minute. */
export function counted({ count, error }: { count: number | null; error?: { code?: string; message?: string } | null }): number { read({ data: null, error }); return count ?? 0; }

/** An addition the page can do without ("others chose too"): when it does not come, the page stands without it and the log says so. */
export function extra<T>({ data, error }: Answer<T>): T | null {
  if (error) console.error(`database, left out: ${error.code ?? ''} ${error.message ?? ''}`.trim());
  return error ? null : data;
}

/** The one record a page is about: when nobody has it, the page is "not found". */
export function found<T>(r: Answer<T | null>): T { return read(r) ?? notFound(); }
