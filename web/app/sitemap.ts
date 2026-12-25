import type { MetadataRoute } from 'next';
import { CITIES } from '@/lib/areas';
import { SERVICES } from '@/lib/catalog';
import { takesJobs } from '@/lib/data';
import { citySlug, SITE } from '@/lib/seo';
import { isLive, SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase/config';
import { createClient } from '@supabase/supabase-js';

export const revalidate = 3600;

/** Every public page for Google: main pages, services, cities, checked companies and pros (not demo, not one who asked not to
 *  be shown while paused), questions. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A date is given only where we know when the page really changed. The same "now" on every page
  // teaches Google to ignore the dates, so fixed pages (services, cities, rules) carry none.
  const out: MetadataRoute.Sitemap = [
    { url: SITE, changeFrequency: 'daily', priority: 1 },
    ...['/search', '/services', '/feed', '/companies', '/online', '/rules', '/join', '/terms', '/privacy'].map((p) => ({ url: SITE + p, changeFrequency: 'weekly' as const, priority: 0.6 })),
    ...SERVICES.map((s) => ({ url: `${SITE}/services/${s.id}`, changeFrequency: 'weekly' as const, priority: 0.7 })),
    ...CITIES.map((c) => ({ url: `${SITE}/near/${citySlug(c.name)}`, changeFrequency: 'weekly' as const, priority: 0.7 })),
  ];
  const questions: MetadataRoute.Sitemap[number] = { url: `${SITE}/questions`, changeFrequency: 'daily', priority: 0.6 };
  out.push(questions);
  if (isLive()) {
    // Public data only, read as an anonymous visitor (no cookies at build time).
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    type Row = { id?: string; slug?: string; pro_id?: string; question_id?: string; created_at: string; publish_at?: string | null; license_checked_at?: string | null; accepting?: boolean; paused_until?: string | null; hide_paused?: boolean };
    // The API gives at most 1,000 rows at a time.
    const all = async (page: (from: number, to: number) => PromiseLike<{ data: Row[] | null }>) => {
      const rows: Row[] = [];
      for (let i = 0; i < 20; i++) { const { data } = await page(i * 1000, i * 1000 + 999); rows.push(...(data ?? [])); if ((data?.length ?? 0) < 1000) break; }
      return rows;
    };
    // If the database cannot be reached (e.g. a build without it), the sitemap still lists the main pages.
    const [everyPro, cos, qs, revs, ans] = await Promise.all([
      all((a, z) => sb.from('pros').select('id, slug, created_at, license_checked_at, accepting, paused_until, hide_paused').eq('status', 'verified').eq('is_demo', false).order('id').range(a, z)),
      all((a, z) => sb.from('companies').select('id, slug, created_at, license_checked_at').eq('status', 'verified').order('id').range(a, z)),
      all((a, z) => sb.from('questions').select('id, created_at').order('created_at', { ascending: false }).order('id').range(a, z)),
      all((a, z) => sb.from('reviews').select('pro_id, created_at, publish_at').order('created_at', { ascending: false }).order('id').range(a, z)),
      all((a, z) => sb.from('answers').select('question_id, created_at').order('created_at', { ascending: false }).order('id').range(a, z)),
    ]).catch((): Row[][] => [[], [], [], [], []]);
    const pros = everyPro.filter((p) => !p.hide_paused || takesJobs(p));
    const now = Date.now();
    const latest = new Map<string, number>(); // page key → when it last changed
    const bump = (key: string | undefined, at: string | null | undefined) => {
      const ms = at ? Date.parse(at) : NaN;
      if (key && ms <= now && ms > (latest.get(key) ?? 0)) latest.set(key, ms);
    };
    for (const p of [...pros, ...cos]) { bump(p.id, p.created_at); bump(p.id, p.license_checked_at); }
    for (const r of revs) bump(r.pro_id, r.publish_at ?? r.created_at); // a review shows on the pro page once published
    for (const q of qs) bump(q.id, q.created_at);
    for (const a of ans) bump(a.question_id, a.created_at);
    const when = (key?: string) => (key && latest.has(key) ? new Date(latest.get(key)!) : undefined);
    for (const p of pros) out.push({ url: `${SITE}/${p.slug}`, lastModified: when(p.id), changeFrequency: 'weekly', priority: 0.8 });
    for (const c of cos) out.push({ url: `${SITE}/company/${c.slug}`, lastModified: when(c.id), changeFrequency: 'weekly', priority: 0.8 });
    for (const q of qs) out.push({ url: `${SITE}/questions/${q.id}`, lastModified: when(q.id), changeFrequency: 'monthly', priority: 0.5 });
    const newest = Math.max(0, ...qs.map((q) => latest.get(q.id!) ?? 0));
    if (newest) questions.lastModified = new Date(newest);
  }
  return out;
}
