import 'server-only';
import { unstable_cache } from 'next/cache';

/**
 * A list that is the same for everybody, read anew about every `seconds`. unstable_cache alone hands the old list once more to
 * the first one who asks and reads anew only behind them: after a quiet night a new pro was not found by name, and a second look
 * found them. A list that is older than twice its time is read at once.
 */
export function kept<T>(load: () => Promise<T>, key: string, seconds: number, tags?: string[]): () => Promise<T> {
  const get = unstable_cache(async () => ({ at: Date.now(), list: await load() }), [key], { revalidate: seconds, tags });
  return async () => { const r = await get(); return Date.now() - r.at < seconds * 2000 ? r.list : load(); };
}
