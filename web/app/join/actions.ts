'use server';
import { redirect } from 'next/navigation';
import { isTeamInvite, type InviteStatus } from '@/lib/invites';
import { getMe } from '@/lib/auth';
import { namesMatch } from '@/lib/names';
import { badText, cleanWordsError, ENGLISH_ONLY, nonLatin, notEnglish } from '@/lib/clean-words';
import { licenseNeeded, serviceById, slugify, TRADES, type Tier, type Trade } from '@/lib/catalog';
import { CLAIM_ERROR, LANG_CLAIM_ERROR, LETTERS_ERROR, NAME_CLAIM_ERROR, TEXT_CLAIM_ERROR, TEXT_LETTERS_ERROR, TRADE_CLAIM_ERROR, claimsLicense, lookAlikeLetters, oddLetters, textClaimsLicense } from '@/lib/claims';
import { accentFromUniform, isHex } from '@/lib/colors';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { ownPhotoUrl } from '@/lib/photos';
import { readExtLinks } from '@/lib/ext-sites';

export type JoinState = { error?: string; errorVars?: Record<string, string>; demo?: boolean; saved?: boolean } | undefined;
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? '').trim().slice(0, max);

// Page address from a name. Accents are dropped first, so "José Peña" becomes "jose-pena", not "jos-pe-a".
// At most 40 letters, so the address printed on cards stays short (a name full of "&" grows: each becomes "and");
// the database takes up to 80.
const nameSlug = (s: string) => slugify(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).slice(0, 40).replace(/-+$/, '');

async function uniqueSlug(table: 'pros' | 'companies', base: string) {
  const sb = await supabaseServer();
  const root = nameSlug(base) || 'pro';
  for (let i = 0; i < 6; i++) {
    const s = i ? `${root}-${Math.random().toString(36).slice(2, 6)}` : root;
    const { data } = await sb.from(table).select('slug').eq('slug', s).maybeSingle();
    if (!data) return s;
  }
  return `${root}-${Date.now().toString(36)}`;
}

// Pros and companies that are still waiting for the check are hidden from other people (row-level security), so
// uniqueSlug cannot see their addresses: a second "Jose Garcia" got the database error "duplicate key ... pros_slug_key".
// When the database says the address is taken, try again with a short random ending.
async function insertWithSlug<R extends { error: { code?: string; message: string } | null }>(table: 'pros' | 'companies', name: string, insert: (slug: string) => PromiseLike<R>): Promise<R> {
  let slug = await uniqueSlug(table, name);
  for (let i = 0; ; i++) {
    const r = await insert(slug);
    if (i >= 4 || !(r.error?.code === '23505' && /slug/.test(r.error.message))) return r;
    slug = `${nameSlug(name) || (table === 'pros' ? 'pro' : 'company')}-${Math.random().toString(36).slice(2, 6)}`;
  }
}

// Service area from the map: a polygon of [lat, lng] points (anywhere in the US), plus its center and reach for sorting.
function serviceArea(f: FormData) {
  const none = { base_lat: null, base_lng: null, service_radius_mi: null, service_polygon: null };
  let pts: [number, number][] = [];
  try { pts = JSON.parse(String(f.get('service_polygon') ?? '[]')); } catch { return none; }
  if (!Array.isArray(pts)) return none;
  pts = pts.filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[0] > 17 && p[0] < 72 && p[1] > -180 && p[1] < -60)
    .slice(0, 60).map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]);
  if (pts.length < 3) return none;
  const lat = pts.reduce((s, p) => s + p[0], 0) / pts.length, lng = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const r = Math.max(...pts.map(([a, b]) => { const dy = (a - lat) * 69, dx = (b - lng) * 69 * Math.cos((lat * Math.PI) / 180); return Math.hypot(dx, dy); }));
  return { base_lat: Math.round(lat * 1e5) / 1e5, base_lng: Math.round(lng * 1e5) / 1e5, service_radius_mi: Math.min(1500, Math.max(1, Math.round(r))), service_polygon: pts };
}

// Full-height photo (background already removed in the browser) and the glow colour taken from the clothes.
function figureOf(f: FormData, uid: string, cur: string | null) {
  if (!f.has('figure_url')) return { url: cur, accent: null as string | null };
  const u = str(f, 'figure_url', 500);
  return { url: u && ownPhotoUrl(u, uid) ? u : null, accent: isHex(f.get('figure_accent')) ? String(f.get('figure_accent')) : null };
}

// California: a CSLB license is needed for jobs over $1,000 (labor + materials) or that need a permit.
const needsLicense = (x: { service_id: string; price?: number | null }) => { const s = serviceById(x.service_id); return Boolean(s && licenseNeeded(s, x.price)); };
function customOf(f: FormData) {
  const names = f.getAll('custom_name').map(String), prices = f.getAll('custom_price').map(String);
  const cats = f.getAll('custom_cat').map(String);
  return names.map((n, i) => ({ name: n.trim().slice(0, 80), price: Number(prices[i]) > 0 ? Math.round(Number(prices[i])) : null, category: (cats[i] ?? '').trim().slice(0, 60) || null }))
    .filter((x) => x.name.length >= 3).slice(0, 60);
}
// Rude words anywhere clients can see, or non-Latin own trade / jobs: refused before saving (the database refuses them too).
const skillsOf = (f: FormData) => str(f, 'skills', 300).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
const langsOf = (f: FormData) => str(f, 'languages', 120).split(',').map((x) => x.trim()).filter(Boolean);
/** Languages list only languages, for everyone: no license words and no letters that only look Latin (like the database). */
const badLang = (x: string) => claimsLicense(x) || lookAlikeLetters(x);
function wordsProblem(f: FormData): string | null {
  const g = (k: string) => f.getAll(k).map(String).join(' ');
  if (badText([g('name'), g('business_name'), g('custom_trade'), g('bio'), g('experience'), g('skills'), g('custom_name'), g('custom_cat')].join(' '))) return 'Please remove rude or offensive words. Clients see this text.';
  if (nonLatin([g('name'), g('business_name'), g('area'), g('languages')].join(' ')) || ['custom_trade', 'bio', 'experience', 'skills'].some((k) => notEnglish(g(k)))
    || [...f.getAll('custom_name'), ...f.getAll('custom_cat')].map(String).some((x) => notEnglish(x))) return ENGLISH_ONLY;
  return null;
}
function licenseProblem(services: { service_id: string; price?: number | null }[], custom: { name: string; price: number | null }[], licensed: boolean): string | null {
  if (licensed) return null;
  const bad = [...services.filter(needsLicense).map((x) => serviceById(x.service_id)!.name), ...custom.filter((c) => (c.price ?? 0) >= 1000).map((c) => c.name)];
  return bad.length ? 'Some chosen jobs need a CSLB license (your price is $1,000 or more, or a permit is needed). They are marked red. Add your license number, lower the price or remove them.' : null;
}
// A price the database keeps (under $1,000,000): checked before anything is saved, so a typo never loses the services.
const customPriceProblem = (custom: { price: number | null }[]) =>
  custom.some((c) => (c.price ?? 0) >= 1000000) ? 'A price must be under $1,000,000. Check the prices of your own services.' : null;
/** Replaces the pro's own services in one step (public.replace_custom_services): when a new one is refused, nothing
 * changes and the saved ones stay as they were. Returns the error. */
async function saveCustom(sb: Awaited<ReturnType<typeof supabaseServer>>, custom: { name: string; price: number | null; category: string | null }[]): Promise<string | null> {
  const { error } = await sb.rpc('replace_custom_services', { items: custom });
  return error ? error.message : null;
}

export async function registerPro(_p: JoinState, f: FormData): Promise<JoinState> {
  const name = str(f, 'name', 60), trade = str(f, 'trade') as Trade; let license = str(f, 'license', 12).replace(/\D/g, '');
  // A team invite counts only while it still works for this person (checked before anything else, so a
  // made-up or used link cannot lend the company's license to a new profile).
  const asked = str(f, 'invite', 40);
  const st = asked && isLive() ? ((await (await supabaseServer()).rpc('invite_status', { invite_code: asked })).data ?? null) as InviteStatus | null : null;
  if (asked && isLive() && !isTeamInvite(st)) return { error: 'This team invite link cannot be used any more. Open the link again to see why, or remove it and sign up as an independent pro.' };
  const invite = asked;
  const tiers = ['standard'] as Tier[]; // one price per job; levels are no longer used
  // Only name, trade and the agreement are needed to sign up; the rest can be filled in later in the account.
  const services = [...f.keys()].filter((k) => k.startsWith('svc_')).map((k) => k.slice(4))
    .filter((id) => serviceById(id)?.trade === trade)
    .map((id) => { const v = Number(str(f, `price_${id}`)); return { service_id: id, price: v > 0 ? Math.round(v) : null }; });

  if (name.length < 3) return { error: 'Enter your name as clients will see it.' };
  if (!Object.hasOwn(TRADES, trade)) return { error: 'Choose your trade.' };
  const ownTrade = trade === 'other' ? str(f, 'custom_trade', 40) : '';
  if (trade === 'other' && ownTrade.length < 2) return { error: 'Write the name of your trade.' };
  if (!f.get('agree')) return { error: 'Tick the box to agree to the Terms of Use' };
  if (hoursOf(f, null).some((h) => h.end_time <= h.start_time)) return { error: 'Set your working days and hours.' };
  const wp = wordsProblem(f); if (wp) return { error: wp };
  // A one-person business shows its name instead of "Independent" (a technician works under the company's name).
  const biz = invite ? '' : str(f, 'business_name', 60);
  if (biz && biz.length < 3) return { error: 'A business name has at least 3 letters.' };
  if ([name, biz, ownTrade].some((x) => oddLetters(x))) return { error: LETTERS_ERROR };
  // The description, experience, skills and area: no letters of other scripts that only look Latin.
  const texts = [str(f, 'bio', 300), str(f, 'experience', 2000), str(f, 'area', 60), ...skillsOf(f)];
  if (texts.some((x) => lookAlikeLetters(x))) return { error: TEXT_LETTERS_ERROR };
  // A new profile has no checked license yet, so neither the name nor the rest may claim one (the database refuses it too).
  if (claimsLicense(name)) return { error: NAME_CLAIM_ERROR };
  if (claimsLicense(biz)) return { error: CLAIM_ERROR };
  if (claimsLicense(ownTrade)) return { error: TRADE_CLAIM_ERROR };
  if (texts.some((x) => textClaimsLicense(x))) return { error: TEXT_CLAIM_ERROR };
  if (langsOf(f).some(badLang)) return { error: LANG_CLAIM_ERROR };
  if (license && !/^\d{5,8}$/.test(license)) return { error: 'A CSLB license number has 5 to 8 digits.' };
  // The pro chose not to send the number for the check: it is not saved, the profile works as unlicensed.
  if (license && !f.get('license_review')) license = '';
  // An independent pro may only use a license in their own name (a company license belongs to a company sign-up).
  if (license && !invite && isLive()) {
    const { data: chk } = await (await supabaseServer()).rpc('cslb_check', { num: license, trd: trade });
    const c = chk as { result?: string; name?: string; name2?: string } | null;
    if (c?.result && !['not_found', 'no_list'].includes(c.result) && !namesMatch(name, c.name, c.name2))
      return { error: 'This license is in the name of {lic}, not {name}. An independent pro can only add their own license. If the license belongs to your company, register the company instead; otherwise remove the number.', errorVars: { lic: [c.name, c.name2].filter(Boolean).join(' / '), name } };
  }
  // No license is fine: such pros take only jobs under $1,000 without a permit (checked below with the chosen services).
  const custom = customOf(f);
  const lp = licenseProblem(services, custom, Boolean(invite) || license.length >= 6) ?? customPriceProblem(custom); if (lp) return { error: lp };
  const ext = readExtLinks(f, 'ext_');
  if (ext.bad) return { error: `This does not look like a ${ext.bad} profile link. Open your profile on ${ext.bad} and copy the address from the browser.` };
  if (!isLive()) return { demo: true };

  const me = await getMe();
  if (!me) redirect('/login?next=/join/pro');
  if (me.pro) redirect('/account');
  const sb = await supabaseServer();
  const photo = str(f, 'photo_override', 500) || str(f, 'photo_url', 500);
  if (photo && !ownPhotoUrl(photo, me.id)) return { error: 'Add a real photo of yourself. Clients choose pros by face.' };
  const work = f.getAll('work_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 24);
  const uniform = isHex(f.get('uniform')) ? String(f.get('uniform')) : null;
  const { error } = await insertWithSlug('pros', name, (slug) => sb.from('pros').insert({
    id: me.id, slug, display_name: name, business_name: biz || null, trade, custom_trade: ownTrade || null, tiers,
    years_exp: Number(str(f, 'years')) || 0, area: str(f, 'area', 60), ...serviceArea(f), bio: str(f, 'bio', 300),
    experience: str(f, 'experience', 2000) || null,
    skills: skillsOf(f),
    languages: langsOf(f),
    license_no: license || null, license_status: license ? 'pending' : 'none', insured: Boolean(f.get('insured')), ext_links: ext.links,
    photo_url: photo || null, uniform_color: uniform, ...((fg) => ({ figure_url: fg.url, accent: fg.url && fg.accent ? fg.accent : accentFromUniform(uniform) }))(figureOf(f, me.id, null)),
  }));
  if (error) return { error: cleanWordsError(error.message) ?? error.message };
  // Join the team first: only a technician who really joined works under the company's license.
  const joinErr = invite ? (await sb.rpc('accept_invite', { invite_code: invite })).error : null;
  const joined = Boolean(invite) && !joinErr;
  // Until the license is confirmed, jobs that need it wait for approval (hidden from clients). A technician works under
  // the company's license, but only once the company itself is verified (the database says which license counts).
  const worksUnder = joined ? ((await sb.rpc('pro_license_no', { p: me.id })).data as string | null) : null;
  if (services.length) await sb.from('pro_services').insert(services.map((s) => { const wait = !worksUnder && needsLicense(s); return { ...s, pro_id: me.id, active: !wait, needs_approval: wait }; }));
  // Rarely refused here (the form checks names, prices and the license first): the profile is saved anyway, and the
  // account page says the own services need to be added again.
  const own = custom.length && (await saveCustom(sb, custom)) ? '&own=failed' : '';
  if (work.length) await sb.from('pro_photos').insert(work.map((url) => ({ pro_id: me.id, url })));
  await sb.from('availability_rules').insert(hoursOf(f, [1, 2, 3, 4, 5]).map((h) => ({ ...h, pro_id: me.id })));
  if (me.role === 'client') await sb.rpc('become', { new_role: 'pro' });
  // Came by a colleague's link: friends on the day the profile is checked (a link that stopped working changes nothing).
  const by = str(f, 'by', 20), mate = by && !(await sb.rpc('accept_pro_link', { c: by })).error ? '&mate=1' : '';
  if (joinErr) redirect(`/account?joined=pro&team=${encodeURIComponent(joinErr.message.replace(/^invite /, ''))}${own}${mate}`);
  redirect((joined ? '/account?joined=team' : '/account?joined=pro') + own + mate);
}

// Working hours from the form: each day may have its own hours (start_N / end_N), else the common start / end.
function hoursOf(f: FormData, fallbackDays: number[] | null) {
  const t = (k: string) => (/^\d{2}:\d{2}$/.test(String(f.get(k) ?? '')) ? String(f.get(k)) : '');
  let rows = [0, 1, 2, 3, 4, 5, 6].filter((d) => f.get(`day_${d}`)).map((d) => ({ weekday: d, start_time: t(`start_${d}`) || t('start') || '08:00', end_time: t(`end_${d}`) || t('end') || '18:00' }));
  if (!rows.length && fallbackDays) rows = fallbackDays.map((d) => ({ weekday: d, start_time: '08:00', end_time: '18:00' }));
  return rows;
}

// Pro edits their own profile. Trade and license stay locked (changing them needs a new check).
export async function updatePro(_p: JoinState, f: FormData): Promise<JoinState> {
  if (!isLive()) return { demo: true };
  const me = await getMe();
  if (!me) redirect('/login?next=/account/profile');
  if (!me.pro) redirect('/join/pro');
  const sb = await supabaseServer();
  const { data: cur } = await sb.from('pros').select('display_name, business_name, trade, photo_url, figure_url, accent, license_no, license_status, company_id, bio, experience, skills, area, languages').eq('id', me.id).single();
  const trade = cur!.trade as Trade;
  const name = str(f, 'name', 60);
  const tiers = ['standard'] as Tier[]; // one price per job; levels are no longer used
  const services = [...f.keys()].filter((k) => k.startsWith('svc_')).map((k) => k.slice(4))
    .filter((id) => serviceById(id)?.trade === trade)
    .map((id) => { const v = Number(str(f, `price_${id}`)); return { service_id: id, price: v > 0 ? Math.round(v) : null }; });
  if (name.length < 3) return { error: 'Enter your name as clients will see it.' };
  if (hoursOf(f, null).some((h) => h.end_time <= h.start_time)) return { error: 'Set your working days and hours.' };
  const wp2 = wordsProblem(f); if (wp2) return { error: wp2 };
  // Own services are saved only when they were changed on this page: a page left open in another tab (with the list as
  // it was then) must not put back an older list over one saved since (custom_edit comes from the services box).
  const customEdited = f.get('custom_edit') === '1';
  const custom = customEdited ? customOf(f) : [];
  // The license the pro works under now: their own checked one, or their company's once the company is verified.
  // An own number being checked, or a company being checked, lets license jobs be added; they wait until then.
  const licOk = Boolean((await sb.rpc('pro_license_no', { p: me.id })).data);
  // A technician works under the company's name: the field is not in the form, and a saved business name stays.
  const biz = cur!.company_id ? (cur!.business_name ?? null) : (str(f, 'business_name', 60) || null);
  if (biz && biz.length < 3) return { error: 'A business name has at least 3 letters.' };
  // Only a changed text is checked, like in the database: an older text never blocks editing the rest.
  if ((name !== cur!.display_name && oddLetters(name)) || (biz !== (cur!.business_name ?? null) && oddLetters(biz))) return { error: LETTERS_ERROR };
  if (name !== cur!.display_name && claimsLicense(name)) return { error: NAME_CLAIM_ERROR };
  if (!licOk && biz !== (cur!.business_name ?? null) && claimsLicense(biz)) return { error: CLAIM_ERROR };
  // The description, experience, skills and area are saved only when changed, so an older text stays exactly as it was
  // (also when the form would cut it or split its skills differently); only new text is checked, and only new skills.
  const same = (k: string, was: string | null) => String(f.get(k) ?? '').trim() === (was ?? '').trim();
  const wasSkills = (cur!.skills ?? []) as string[];
  const keep = { bio: same('bio', cur!.bio), experience: same('experience', cur!.experience), area: same('area', cur!.area), skills: same('skills', wasSkills.join(', ')) };
  const fresh = [keep.bio ? '' : str(f, 'bio', 300), keep.experience ? '' : str(f, 'experience', 2000), keep.area ? '' : str(f, 'area', 60),
    ...(keep.skills ? [] : skillsOf(f).filter((x) => !wasSkills.includes(x)))];
  if (fresh.some((x) => lookAlikeLetters(x))) return { error: TEXT_LETTERS_ERROR };
  if (!licOk && fresh.some((x) => textClaimsLicense(x))) return { error: TEXT_CLAIM_ERROR };
  // Languages like skills: an unchanged field keeps the saved list exactly as it is (a saved entry may hold a comma),
  // and of a changed one only new entries are checked (an older entry clients do not see stays until the pro removes it).
  const wasLangs = (Array.isArray(cur!.languages) ? (cur!.languages as unknown[]).flat(9) : []).filter((x): x is string => typeof x === 'string');
  const keepLangs = same('languages', wasLangs.join(', '));
  if (!keepLangs && langsOf(f).some((x) => !wasLangs.includes(x) && badLang(x))) return { error: LANG_CLAIM_ERROR };
  const lp = licenseProblem(services, custom, licOk || Boolean(cur!.license_no) || Boolean(cur!.company_id)) ?? customPriceProblem(custom); if (lp) return { error: lp };
  const newPhoto = str(f, 'photo_override', 500) || str(f, 'photo_url', 500);
  const fg = figureOf(f, me.id, cur!.figure_url);
  const uniform = isHex(f.get('uniform')) ? String(f.get('uniform')) : null;
  const { error } = await sb.from('pros').update({
    display_name: name, business_name: biz, tiers, years_exp: Number(str(f, 'years')) || 0, ...serviceArea(f),
    ...(keep.bio ? {} : { bio: str(f, 'bio', 300) }), ...(keep.area ? {} : { area: str(f, 'area', 60) }),
    ...(keep.experience ? {} : { experience: str(f, 'experience', 2000) || null }),
    ...(keep.skills ? {} : { skills: skillsOf(f) }),
    ...(keepLangs ? {} : { languages: langsOf(f) }),
    insured: Boolean(f.get('insured')), uniform_color: uniform, figure_url: fg.url,
    // the full-height photo sets its own glow colour; without it the page uses the work-clothes colour
    accent: fg.url ? (fg.accent ?? (cur!.figure_url ? cur!.accent : accentFromUniform(uniform))) : accentFromUniform(uniform),
    photo_url: newPhoto && ownPhotoUrl(newPhoto, me.id) ? newPhoto : cur!.photo_url,
  }).eq('id', me.id);
  if (error) return { error: cleanWordsError(error.message) ?? error.message };
  // Keep job counters: services that are no longer offered are switched off, not deleted.
  const off = sb.from('pro_services').update({ active: false, needs_approval: false }).eq('pro_id', me.id);
  await (services.length ? off.not('service_id', 'in', `(${services.map((x) => x.service_id).join(',')})`) : off);
  if (services.length) {
    const { error: e2 } = await sb.from('pro_services').upsert(services.map((x) => { const wait = !licOk && needsLicense(x); return { ...x, pro_id: me.id, active: !wait, needs_approval: wait }; }), { onConflict: 'pro_id,service_id' });
    if (e2) return { error: e2.message };
  }
  const ce = customEdited ? await saveCustom(sb, custom) : null;
  if (ce) return { error: cleanWordsError(ce) ?? 'Your own services were not saved. The ones saved before are kept. Check their names and prices.' };
  await sb.from('availability_rules').delete().eq('pro_id', me.id);
  const hrs = hoursOf(f, null); if (hrs.length) await sb.from('availability_rules').insert(hrs.map((h) => ({ ...h, pro_id: me.id })));
  return { saved: true };
}

export async function registerCompany(_p: JoinState, f: FormData): Promise<JoinState> {
  const name = str(f, 'name', 80), trade = str(f, 'trade') as Trade, license = str(f, 'license', 12).replace(/\D/g, '');
  const accent = isHex(f.get('accent')) ? String(f.get('accent')) : '#B57A50';
  const base = ['dark', 'graphite', 'light', 'teal'].includes(str(f, 'base')) ? str(f, 'base') : 'dark';
  if (name.length < 3) return { error: 'Enter the company name.' };
  if (!f.get('agree')) return { error: 'Please confirm your licenses and agree to the Terms of Use.' };
  if (badText([name, str(f, 'about', 2000), str(f, 'city', 60)].join(' '))) return { error: 'Please remove rude or offensive words. Clients see this text.' };
  if (nonLatin([name, str(f, 'city', 60)].join(' ')) || notEnglish(str(f, 'about', 2000))) return { error: ENGLISH_ONLY };
  if (!Object.hasOwn(TRADES, trade)) return { error: 'Choose the main trade.' };
  // A company is a team, and a team needs a CSLB license even for small jobs (CSLB bulletin 24-07), whatever the trade.
  // Without a license one person joins as a pro with a business name (see the note on the company sign-up page).
  if (!license) return { error: 'A CSLB license number is required.' };
  if (license && !/^\d{5,8}$/.test(license)) return { error: 'A CSLB license number has 5 to 8 digits.' };
  if (!isLive()) return { demo: true };

  const me = await getMe();
  if (!me) redirect('/login?next=/join/company');
  if (me.companies.some((c) => c.role !== 'technician')) redirect('/business');
  if (me.companies.length) return { error: 'You already work as a technician in a company team. One account works in one company.' };
  const sb = await supabaseServer();
  const logoUrl = str(f, 'logo_url', 500);
  const logo = logoUrl && ownPhotoUrl(logoUrl, me.id) ? logoUrl : null;
  const { data, error } = await insertWithSlug('companies', name, (slug) => sb.from('companies').insert({
    slug, name, trade, accent, base_theme: base, logo_url: logo,
    city: str(f, 'city', 60), license_no: license || null, since_year: Number(str(f, 'since')) || null,
    warranty_months: Number(str(f, 'warranty')) || 0, about: str(f, 'about', 800), owner_id: me.id,
  }).select('id').single());
  if (error) return { error: cleanWordsError(error.message) ?? error.message };
  await sb.from('company_members').insert({ company_id: data.id, profile_id: me.id, role: 'owner' });
  if (me.role === 'client') await sb.rpc('become', { new_role: 'company' });
  redirect('/business?joined=1');
}

export async function updateCompany(_p: JoinState, f: FormData): Promise<JoinState> {
  if (!isLive()) return { demo: true };
  const me = await getMe();
  if (!me) redirect('/login?next=/business/profile');
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) redirect('/join/company');
  const name = str(f, 'name', 80);
  if (name.length < 3) return { error: 'Enter the company name.' };
  const logoUrl = str(f, 'logo_url', 500);
  const sb = await supabaseServer();
  const patch: Record<string, unknown> = {
    name, city: str(f, 'city', 60), since_year: Number(str(f, 'since')) || null, warranty_months: Number(str(f, 'warranty')) || 0,
    about: str(f, 'about', 800), accent: isHex(f.get('accent')) ? String(f.get('accent')) : '#B57A50',
    base_theme: ['dark', 'graphite', 'light', 'teal'].includes(str(f, 'base')) ? str(f, 'base') : 'dark',
  };
  if (logoUrl && ownPhotoUrl(logoUrl, me.id)) patch.logo_url = logoUrl;
  const { error } = await sb.from('companies').update(patch).eq('id', co.id);
  return error ? { error: error.message } : { saved: true };
}

// "My trade is not in the list": saved for NovaFides admins.
export async function requestTrade(name: string): Promise<{ ok: boolean; error?: string }> {
  const n = String(name ?? '').trim().slice(0, 60);
  if (n.length < 2) return { ok: false, error: 'Write the name of your trade.' };
  if (badText(n)) return { ok: false, error: 'Please remove rude or offensive words. Clients see this text.' };
  if (notEnglish(n)) return { ok: false, error: ENGLISH_ONLY };
  if (!isLive()) return { ok: true };
  const me = await getMe(); if (!me) return { ok: false, error: 'Please sign in first.' };
  const { error } = await (await supabaseServer()).from('trade_requests').insert({ name: n });
  if (error && !/duplicate|unique/i.test(error.message)) return { ok: false, error: /limit/.test(error.message) ? 'You already sent 5 trades. Thank you!' : 'Could not send. Try again.' };
  return { ok: true };
}

// Live hint in the sign-up form: what the CSLB master list says about the typed number (public data).
export async function checkLicense(n: string, trade: string) {
  const num = String(n ?? '').replace(/\D/g, '');
  if (!/^\d{5,8}$/.test(num) || !isLive()) return null;
  const me = await getMe(); if (!me) return null;
  const { data } = await (await supabaseServer()).rpc('cslb_check', { num, trd: String(trade ?? '') });
  return data ?? null;
}
