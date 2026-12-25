import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { claimsLicense, cslbNo, textClaimsLicense } from './claims';
import { DEMO_COMPANIES, DEMO_PROS } from './demo';
import { showDemo } from './demo-view';
import { nameFit } from './find-name';
import { ownDoes, ownFit, type OwnWords } from './find-own';
import { isLive, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase/config';
import type { Trade } from './catalog';

export type NameHit = {
  kind: 'pro' | 'co'; id: string; slug: string; name: string; trade: Trade; custom: string | null;
  /** The company a technician works in, or the pro's own business name. */ firm: string | null; area: string;
  /** Not checked by NovaFides yet, not taking jobs now: said next to the name. */ fresh: boolean; paused: boolean; /** 4 the whole name … 1 a start or a slip */ fit: number;
};
type Entry = Omit<NameHit, 'fit' | 'paused'> & { demo: boolean; off: boolean; until: string | null; hide: boolean };

/**
 * Public names of pros and companies: what any visitor may read (an anonymous client, so nobody's own rights widen the
 * list kept for everybody), read again about once a minute. Unapproved profiles and unchecked companies are not here.
 */
const load = unstable_cache(async (): Promise<Entry[]> => {
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } }); const out: Entry[] = [];
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const cos = await sb.from('companies').select('id, slug, name, trade, city').eq('status', 'verified').order('id').limit(1000);
  if (cos.error) throw cos.error;
  for (const c of (cos.data ?? []) as any[]) out.push({ kind: 'co', id: c.id, slug: c.slug, name: c.name, trade: c.trade, custom: null, firm: null, area: c.city ?? '', fresh: false, demo: false, off: false, until: null, hide: false });
  for (let from = 0; from < 20000; from += 1000) { // the API gives at most 1,000 rows at a time
    const { data, error } = await sb.from('pros').select('id, slug, display_name, business_name, trade, custom_trade, area, status, is_demo, accepting, paused_until, hide_paused, company_id, license_no, license_status, company:companies(name, status, license_no)')
      .in('status', ['verified', 'pending']).order('id').range(from, from + 999);
    if (error) throw error;
    for (const p of (data ?? []) as any[]) {
      const lic = (p.company?.status === 'verified' && cslbNo(p.company.license_no)) || (p.license_status === 'verified' && cslbNo(p.license_no));
      // As on the profile: a name that claims a license is shown only with one; a technician works under the company's name.
      const own = !p.company_id && p.business_name && (lic || !claimsLicense(p.business_name)) ? p.business_name as string : null;
      out.push({ kind: 'pro', id: p.id, slug: p.slug, name: p.display_name, trade: p.trade, custom: p.custom_trade && (lic || !claimsLicense(p.custom_trade)) ? p.custom_trade : null,
        firm: p.company?.status === 'verified' ? p.company.name : own, area: p.area && (lic || !textClaimsLicense(p.area)) ? p.area : '', fresh: p.status === 'pending' && !p.is_demo, demo: Boolean(p.is_demo),
        off: p.accepting === false, until: p.paused_until ?? null, hide: Boolean(p.hide_paused) });
    }
    if ((data ?? []).length < 1000) break;
  }
  return out;
}, ['public-names-1'], { revalidate: 60 });

/** Trades and jobs in pros' own words, as any visitor may read them; read again about once a minute. */
const loadOwn = unstable_cache(async (): Promise<(OwnWords & { id: string })[]> => {
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } }); const by = new Map<string, OwnWords & { id: string }>();
  const of = (id: string) => { const o = by.get(id) ?? { id, trade: null, jobs: [] }; by.set(id, o); return o; };
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from('pros').select('id, custom_trade').eq('trade', 'other').not('custom_trade', 'is', null).order('id').range(from, from + 999);
    if (error) throw error; for (const p of data ?? []) of(p.id).trade = p.custom_trade; if ((data ?? []).length < 1000) break;
  }
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await sb.from('pro_custom_services').select('pro_id, name').eq('needs_approval', false).order('id').range(from, from + 999);
    if (error) throw error; for (const x of data ?? []) of(x.pro_id).jobs.push(x.name); if ((data ?? []).length < 1000) break;
  }
  return [...by.values()];
}, ['own-words-1'], { revalidate: 60 });
/** Pros whose own trade or own job the typed words name, or one of these jobs of the site's list (`jobs`: English names). Who
 *  they are now, and whether they may take it, is for the caller to check: this list is a minute old. */
export async function ownIds(typed: string, jobs: string[]): Promise<string[]> {
  if (!isLive() || (!typed.trim() && !jobs.length)) return [];
  try { return (await loadOwn()).filter((o) => ownFit(typed.slice(0, 80), o) !== undefined || jobs.some((j) => ownDoes(j, o) !== undefined)).map((o) => o.id).slice(0, 50); } catch { return []; /* not read: the rest of the search works */ }
}

/**
 * Pros and companies whose name fits the typed words, the closest first. A paused pro who asked not to be listed is left
 * out, and so is a technician found only by the company's name when the company is here: one line for its whole team.
 * `forAll`: the same answer whoever asks (no demo profiles, nobody's account is read), and names that cannot be read are an error.
 * `people`: checked pros only (whom one may recommend): a company's name then finds everybody who works there.
 */
export async function findByName(typed: string, limit = 8, forAll = false, people = false): Promise<NameHit[]> {
  const q = typed.trim().slice(0, 80); if (q.length < 2) return [];
  const demo = !forAll && await showDemo();
  let all: Entry[] = [];
  if (!isLive()) all = [...DEMO_COMPANIES.map((c) => ({ kind: 'co' as const, id: c.id, slug: c.slug, name: c.name, trade: c.trade, custom: null, firm: null, area: c.city, fresh: false, demo: false, off: false, until: null, hide: false })),
    ...DEMO_PROS.map((p) => ({ kind: 'pro' as const, id: p.id, slug: p.slug, name: p.name, trade: p.trade, custom: null, firm: p.company?.name ?? p.businessName ?? null, area: p.area, fresh: false, demo: false, off: !p.accepting, until: null, hide: false }))];
  else try { all = await load(); } catch (e) { if (forAll) throw e; return []; /* the names could not be read: the search by problem still works */ }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const out: NameHit[] = [];
  for (const { demo: d, off, until, hide, ...e } of all) {
    const paused = off && !(until && until <= today); if ((d && !demo) || (paused && hide) || (people && (e.kind === 'co' || e.fresh))) continue;
    const fit = nameFit(q, [e.name, e.kind === 'pro' ? e.firm : null]); if (fit) out.push({ ...e, paused, fit });
  }
  const cos = new Set(out.filter((h) => h.kind === 'co').map((h) => h.name));
  // The closest first; a company before its technicians; then by name.
  return out.filter((h) => h.kind === 'co' || !h.firm || !cos.has(h.firm) || nameFit(q, [h.name]) > 0).sort((a, b) => b.fit - a.fit || Number(b.kind === 'co') - Number(a.kind === 'co') || Number(a.paused) - Number(b.paused) || a.name.localeCompare(b.name)).slice(0, limit);
}
