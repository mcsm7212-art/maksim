'use server';
import { redirect } from 'next/navigation';
import { rememberEntry } from '../auth/remember-entry';
import { isTeamInvite, type InviteStatus } from '@/lib/invites';
import { getMe } from '@/lib/auth';
import { namesMatch } from '@/lib/names';
import { badText, cleanWordsError, ENGLISH_ONLY, nonLatin, notEnglish } from '@/lib/clean-words';
import { licenseNeeded, serviceById, slugify, TRADES, type Tier, type Trade } from '@/lib/catalog';
import { CLAIM_ERROR, LANG_CLAIM_ERROR, LETTERS_ERROR, NAME_CLAIM_ERROR, TEXT_CLAIM_ERROR, TEXT_LETTERS_ERROR, TRADE_CLAIM_ERROR, claimsLicense, lookAlikeLetters, oddLetters, textClaimsLicense } from '@/lib/claims';
import { accentFromUniform, isHex } from '@/lib/colors';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { keepYes } from '@/lib/link-yes';
import { ownPhotoUrl } from '@/lib/photos';
import { readExtLinks } from '@/lib/ext-sites';
import { OTHER_NOW, otherNow } from '@/lib/signed-out';
import { failed, pressedAgain } from '@/lib/lost';
import { knownFromForm, knownFromRows, MAX_SKILLS, mergeServices, wasOf } from '@/lib/profile-known';
import { companyChanges, companyFromForm, companyFromRow, companyWas, type CompanyKnown } from '@/lib/company-known';
import { pacificParts } from '@/lib/time';
import { HOURS_WRONG, mergeWeek, NO_DAY, saveWeek, weekOf } from '@/lib/week-hours';
import { emptyJob, OWN_NAME, OWN_TWICE, ownLicense, ownNeedsLicense, ownProblem, priceWrong } from './own-jobs';
import { typedPrice } from '@/lib/money';

export type JoinState = { error?: string; errorVars?: Record<string, string>; demo?: boolean; saved?: boolean;
  /** Parts of the form changed in another tab or on another device after this page was opened: they stay as they are saved now. */ newer?: string[] } | undefined;
/** The database did not take it and gave no reason a person can use. */
const AGAIN = 'Could not save. Check the connection and try again.';
// (a browser sends each line break as two letters: a text of 2,000 with paragraphs would lose its end)
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
/** The digits of a license number, whatever stands around them ("CSLB #1045872"): cut short, it would be another number. */
const licenseDigits = (f: FormData) => str(f, 'license').replace(/\D/g, '');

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

// California: a CSLB license is needed for jobs of $1,000 or more (labor + materials) or that need a permit.
const needsLicense = (x: { service_id: string; price?: number | null }) => { const s = serviceById(x.service_id); return Boolean(s && licenseNeeded(s, x.price)); };
type OwnJob = { name: string; price: number | null; category: string | null };
/** The pro's own jobs as they were typed: only empty rows are left out, a job that cannot be saved is said (ownWords). */
function customOf(f: FormData): OwnJob[] {
  const names = f.getAll('custom_name').map(String), prices = f.getAll('custom_price').map(String);
  const cats = f.getAll('custom_cat').map(String);
  return names.map((n, i) => ({ name: n.trim().slice(0, 80), price: typedPrice(prices[i]), category: (cats[i] ?? '').trim().slice(0, 60) || null }))
    .filter((x) => !emptyJob(x));
}
/** Why a price of a chosen job of the site's list cannot be read as it was typed: said before anything is saved or compared. */
const oddPrice = (f: FormData) => [...f.keys()].filter((k) => k.startsWith('svc_')).map((k) => priceWrong(f.get(`price_${k.slice(4)}`))).find(Boolean) ?? null;
const ownWords = (custom: OwnJob[]) => custom.map((_, i) => ownProblem(custom, i)).find(Boolean) ?? null;
// Rude words anywhere clients can see, or non-Latin own trade / jobs: refused before saving (the database refuses them too).
const skillsOf = (f: FormData) => str(f, 'skills', 300).split(',').map((x) => x.trim()).filter(Boolean);
/** More skills than a page takes are never cut off in silence: the pro chooses which ones stay. */
const skillsProblem = (f: FormData): JoinState => { const n = skillsOf(f).length - MAX_SKILLS; return n > 0 ? { error: 'You can list up to 12 skills. Take out {n}.', errorVars: { n: String(n) } } : undefined; };
const langsOf = (f: FormData) => str(f, 'languages', 120).split(',').map((x) => x.trim()).filter(Boolean);
const yearsOf = (f: FormData) => Math.min(60, Math.max(0, Math.round(Number(str(f, 'years'))) || 0));
/** Languages list only languages, for everyone: no license words and no letters that only look Latin (like the database). */
const badLang = (x: string) => claimsLicense(x) || lookAlikeLetters(x);
function wordsProblem(f: FormData): string | null {
  const g = (k: string) => f.getAll(k).map(String).join(' ');
  if (badText([g('name'), g('business_name'), g('custom_trade'), g('bio'), g('experience'), g('skills'), g('custom_name'), g('custom_cat')].join(' '))) return 'Please remove rude or offensive words. Clients see this text.';
  if (nonLatin([g('name'), g('business_name'), g('area'), g('languages')].join(' ')) || ['custom_trade', 'bio', 'experience', 'skills'].some((k) => notEnglish(g(k)))
    || [...f.getAll('custom_name'), ...f.getAll('custom_cat')].map(String).some((x) => notEnglish(x))) return ENGLISH_ONLY;
  return null;
}
function licenseProblem(services: { service_id: string; price?: number | null }[], custom: OwnJob[], licensed: boolean, trade: Trade): string | null {
  // (no license covers the bigger jobs of a handyman, not the one of their company either: job_licensed)
  if ((licensed && trade !== 'handyman') || (!services.some(needsLicense) && !custom.some(ownNeedsLicense))) return null;
  // A handyman has no field for a license number (jobs under $1,000 without a permit need none), so none is asked for.
  return trade === 'handyman' ? 'Some chosen jobs need a CSLB license (your price is $1,000 or more, or a permit is needed). They are marked red. Lower the price or remove them.'
    : 'Some chosen jobs need a CSLB license (your price is $1,000 or more, or a permit is needed). They are marked red. Add your license number, lower the price or remove them.';
}
// A price the database keeps (under $1,000,000): checked before anything is saved, so a typo never loses the services.
const priceProblem = (services: { price?: number | null }[], custom: { price: number | null }[]) => (custom.some((c) => (c.price ?? 0) >= 1000000) ? 'A price must be under $1,000,000. Check the prices of your own services.'
  : services.some((x) => (x.price ?? 0) >= 1000000) ? 'A price must be under $1,000,000. Check your prices.' : null);
/** Replaces the pro's own services in one step (public.replace_custom_services): when a new one is refused, nothing
 * changes and the saved ones stay as they were. Returns why not, in words. */
async function saveCustom(sb: Awaited<ReturnType<typeof supabaseServer>>, custom: OwnJob[], trade: Trade): Promise<string | null> {
  const { error } = await sb.rpc('replace_custom_services', { items: custom }); if (!error) return null;
  const m = error.message, needs = custom.find(ownNeedsLicense);
  return /license needed/.test(m) && needs ? ownLicense(needs.name, trade === 'handyman') : /one_name/.test(m) ? OWN_TWICE : /name_check/.test(m) ? OWN_NAME
    : cleanWordsError(m) ?? 'Your own services were not saved. The ones saved before are kept. Check their names and prices.';
}

export async function registerPro(_p: JoinState, f: FormData): Promise<JoinState> {
  const name = str(f, 'name', 60), trade = str(f, 'trade') as Trade; let license = licenseDigits(f);
  // A team invite counts only while it still works for this person (checked before anything else, so a
  // made-up or used link cannot lend the company's license to a new profile).
  const asked = str(f, 'invite', 40);
  const { data: st, error: silent } = asked && isLive() ? await (await supabaseServer()).rpc('invite_status', { invite_code: asked }) : { data: null, error: null };
  if (silent) return { error: AGAIN };
  if (asked && isLive() && !isTeamInvite(st as InviteStatus | null)) return { error: 'This team invite link cannot be used any more. Open the link again to see why, or remove it and sign up as an independent pro.' };
  const invite = asked;
  const tiers = ['standard'] as Tier[]; // one price per job; levels are no longer used
  // Only name, trade and the agreement are needed to sign up; the rest can be filled in later in the account.
  const services = [...f.keys()].filter((k) => k.startsWith('svc_')).map((k) => k.slice(4))
    .filter((id) => serviceById(id)?.trade === trade)
    .map((id) => ({ service_id: id, price: typedPrice(f.get(`price_${id}`)) }));

  if (name.length < 3) return { error: 'Enter your name as clients will see it.' };
  if (!Object.hasOwn(TRADES, trade)) return { error: 'Choose your trade.' };
  const ownTrade = trade === 'other' ? str(f, 'custom_trade', 40) : '';
  if (trade === 'other' && ownTrade.length < 2) return { error: 'Write the name of your trade.' };
  if (!f.get('agree')) return { error: 'Tick the box to agree to the Terms of Use' };
  // Never other days or hours than the pro typed: without a day, or with a wrong time, the form says so.
  const week = weekOf(f); if (!week) return { error: HOURS_WRONG };
  if (!Object.keys(week).length) return { error: NO_DAY };
  const wp = wordsProblem(f) ?? oddPrice(f); if (wp) return { error: wp };
  const sk = skillsProblem(f); if (sk) return sk;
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
  // The pro unticked "Send it to the admin" and the form said that the number will not be saved: the profile works as unlicensed.
  // A form that says nothing about it (sent while the look-up still ran, or without scripts) sends the number for the check.
  if (f.get('license_skip')) license = '';
  // An independent pro may only use a license in their own name (a company license belongs to a company sign-up).
  if (license && !invite && isLive()) {
    const { data: chk } = await (await supabaseServer()).rpc('cslb_check', { num: license, trd: trade });
    const c = chk as { result?: string; name?: string; name2?: string } | null;
    if (c?.result && !['not_found', 'no_list'].includes(c.result) && !namesMatch(name, c.name, c.name2))
      return { error: 'This license is in the name of {lic}, not {name}. An independent pro can only add their own license. If the license belongs to your company, register the company instead; otherwise remove the number.', errorVars: { lic: [c.name, c.name2].filter(Boolean).join(' / '), name: name.replace(/\.$/, '') } };
  }
  // No license is fine: such pros take only jobs under $1,000 without a permit (checked below with the chosen services).
  const custom = customOf(f);
  const lp = licenseProblem(services, custom, Boolean(invite) || Boolean(license), trade) ?? priceProblem(services, custom) ?? ownWords(custom); if (lp) return { error: lp };
  const ext = readExtLinks(f, 'ext_');
  if (ext.bad) return { error: 'This does not look like a {site} profile link. Open your profile on {site} and copy the address from the browser.', errorVars: { site: ext.bad } };
  if (!isLive()) return { demo: true };

  const me = await getMe();
  if (!me) redirect('/login?next=/join/pro');
  if (otherNow(f, me.id)) return { error: OTHER_NOW };
  if (me.pro) { await rememberEntry('pro'); redirect('/account'); }
  const sb = await supabaseServer();
  const photo = str(f, 'photo_override', 500) || str(f, 'photo_url', 500);
  if (photo && !ownPhotoUrl(photo, me.id)) return { error: 'Add a real photo of yourself. Clients choose pros by face.' };
  const work = f.getAll('work_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 24);
  const uniform = isHex(f.get('uniform')) ? String(f.get('uniform')) : null;
  const { error } = await insertWithSlug('pros', name, (slug) => sb.from('pros').insert({
    id: me.id, slug, display_name: name, business_name: biz || null, trade, custom_trade: ownTrade || null, tiers,
    years_exp: yearsOf(f), area: str(f, 'area', 60), ...serviceArea(f), bio: str(f, 'bio', 300),
    experience: str(f, 'experience', 2000) || null,
    skills: skillsOf(f),
    languages: langsOf(f),
    license_no: license || null, license_status: license ? 'pending' : 'none', insured: Boolean(f.get('insured')), ext_links: ext.links,
    photo_url: photo || null, uniform_color: uniform, ...((fg) => ({ figure_url: fg.url, accent: fg.url && fg.accent ? fg.accent : accentFromUniform(uniform) }))(figureOf(f, me.id, null)),
  }));
  if (error) return { error: cleanWordsError(error.message) ?? AGAIN };
  // Join the team first: only a technician who really joined works under the company's license.
  const joinErr = invite ? (await sb.rpc('accept_invite', { invite_code: invite, leaving: '' })).error : null;
  const joined = Boolean(invite) && !joinErr;
  // Until the license is confirmed, jobs that need it wait for approval (hidden from clients). A technician works under
  // the company's license, but only once the company itself is verified (the database says which license counts).
  // (without its answer no job is saved as "waiting" that nobody would open later: the next page asks for the jobs again)
  const { data: worksUnder, error: unread } = joined ? await sb.rpc('pro_license_no', { p: me.id }) : { data: null, error: null };
  // Rarely refused (the form is checked before): the profile stays, and the next page names each part that was not saved and
  // leads to the place where the pro adds it again (app/join/pro/page.tsx).
  const lost = [
    services.length && (Boolean(unread) || (await sb.from('pro_services').insert(services.map((s) => { const wait = !worksUnder && needsLicense(s); return { ...s, pro_id: me.id, active: !wait, needs_approval: wait }; }))).error) && 'jobs',
    custom.length && (await saveCustom(sb, custom, trade)) && 'own',
    work.length && (await sb.from('pro_photos').insert(work.map((url) => ({ pro_id: me.id, url })))).error && 'photos',
    (await saveWeek(sb, me.id, week)) && 'hours',
  ].filter(Boolean).join(',');
  if (me.role === 'client') await sb.rpc('become', { new_role: 'pro' });
  // Came by a colleague's link: friends on the day the profile is checked (a link that stopped working changes nothing).
  const by = str(f, 'by', 20), yes = by ? await sb.rpc('accept_pro_link', { c: by }) : null, mate = yes && !yes.error ? '&mate=1' : '';
  if (yes?.data === 'waits') await keepYes(by, me.id);
  const done = `joined=${joined ? 'team' : 'pro'}${joinErr ? `&team=${encodeURIComponent(joinErr.message.replace(/^invite /, ''))}` : ''}${mate}`;
  await rememberEntry('pro');
  redirect(lost ? `/join/pro?lost=${lost}&${done}` : `/account?${done}`);
}

// Pro edits their own profile. Trade and license stay locked (changing them needs a new check).
// A page left open in another tab or on another device never puts older texts, prices or hours back: only what was changed
// on it is written (lib/profile-known), and the answer names the parts that are newer on the site.
export async function updatePro(_p: JoinState, f: FormData): Promise<JoinState> {
  if (!isLive()) return { demo: true };
  const me = await getMe();
  if (!me) redirect('/login?next=/account/profile');
  if (otherNow(f, me.id)) return { error: OTHER_NOW }; // the words, prices and hours of this form are another pro's
  if (!me.pro) redirect('/join/pro');
  const sb = await supabaseServer();
  const [{ data: cur }, { data: svcs, error: e1 }, { data: hours, error: e2 }] = await Promise.all([
    sb.from('pros').select('display_name, business_name, trade, years_exp, photo_url, figure_url, accent, uniform_color, service_polygon, base_lat, base_lng, service_radius_mi, license_no, company_id, insured, insurance_kind, insurance_claimed, bio, experience, skills, area, languages').eq('id', me.id).single(),
    sb.from('pro_services').select('service_id, price, active, needs_approval').eq('pro_id', me.id),
    sb.from('availability_rules').select('weekday, start_time, end_time').eq('pro_id', me.id),
  ]);
  if (!cur || e1 || e2) return { error: AGAIN };
  const saved = knownFromRows(cur, svcs, hours), was = wasOf(f) ?? saved, now = knownFromForm(f);
  const touched = (k: string) => k in now.text && now.text[k] !== (was.text[k] ?? '');
  const trade = cur.trade as Trade;
  const name = str(f, 'name', 60);
  if (name.length < 3) return { error: 'Enter your name as clients will see it.' };
  const days = weekOf(f); if (!days) return { error: HOURS_WRONG };
  const week = mergeWeek(days, was.week, saved.week);
  if (!Object.keys(days).length || !Object.keys(week.week).length) return { error: NO_DAY };
  const wp2 = wordsProblem(f) ?? oddPrice(f); if (wp2) return { error: wp2 };
  const sk = touched('skills') ? skillsProblem(f) : undefined; if (sk) return sk;
  const mine = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([id]) => serviceById(id)?.trade === trade));
  const nowSvc = mine(now.svc), wasSvc = mine(was.svc), jobs = mergeServices(nowSvc, wasSvc, saved.svc);
  // A price typed here is a whole number; one saved before stays exactly as it is.
  const services = Object.entries(jobs.svc).map(([id, p]) => ({ service_id: id, price: p ? (nowSvc[id] !== wasSvc[id] ? Math.round(Number(p)) : Number(p)) : null }));
  // Own services are saved only when they were changed on this page: a page left open in another tab (with the list as
  // it was then) must not put back an older list over one saved since (custom_edit comes from the services box).
  const customEdited = f.get('custom_edit') === '1';
  const custom = customEdited ? customOf(f) : [];
  // The license the pro works under now: their own checked one, or their company's once the company is verified.
  // An own number being checked, or a company being checked, lets license jobs be added; they wait until then. (An unread
  // answer is not "no license": it would hide the jobs of a licensed pro from clients.)
  const { data: lic, error: e0 } = await sb.rpc('pro_license_no', { p: me.id }); if (e0) return { error: AGAIN };
  const licOk = Boolean(lic);
  // A technician works under the company's name: the field is not in the form, and a saved business name stays.
  const biz = str(f, 'business_name', 60) || null, newBiz = touched('business_name') && !cur.company_id;
  if (newBiz && biz && biz.length < 3) return { error: 'A business name has at least 3 letters.' };
  // Only a changed text is checked, like in the database: an older text never blocks editing the rest.
  if ((touched('name') && oddLetters(name)) || (newBiz && oddLetters(biz))) return { error: LETTERS_ERROR };
  if (touched('name') && claimsLicense(name)) return { error: NAME_CLAIM_ERROR };
  if (!licOk && newBiz && claimsLicense(biz)) return { error: CLAIM_ERROR };
  // The description, experience, skills, area and languages are saved only when changed here, so an older text stays
  // exactly as it was (also when the form would cut it or split its list differently: a saved entry may hold a comma);
  // only new text is checked, and of the lists only new entries.
  const wasSkills = (cur.skills ?? []) as string[];
  const fresh = [touched('bio') ? str(f, 'bio', 300) : '', touched('experience') ? str(f, 'experience', 2000) : '', touched('area') ? str(f, 'area', 60) : '',
    ...(touched('skills') ? skillsOf(f).filter((x) => !wasSkills.includes(x)) : [])];
  if (fresh.some((x) => lookAlikeLetters(x))) return { error: TEXT_LETTERS_ERROR };
  if (!licOk && fresh.some((x) => textClaimsLicense(x))) return { error: TEXT_CLAIM_ERROR };
  const wasLangs = (Array.isArray(cur.languages) ? (cur.languages as unknown[]).flat(9) : []).filter((x): x is string => typeof x === 'string');
  if (touched('languages') && langsOf(f).some((x) => !wasLangs.includes(x) && badLang(x))) return { error: LANG_CLAIM_ERROR };
  const lp = licenseProblem(services, custom, licOk || Boolean(cur.license_no) || Boolean(cur.company_id), trade) ?? priceProblem(services, custom) ?? ownWords(custom); if (lp) return { error: lp };
  const fg = figureOf(f, me.id, cur.figure_url), figure = touched('figure_url') ? fg.url : cur.figure_url;
  const uniform = touched('uniform') ? (isHex(f.get('uniform')) ? String(f.get('uniform')) : null) : cur.uniform_color;
  const newPhoto = str(f, 'photo_override', 500);
  const patch = {
    ...(touched('name') ? { display_name: name } : {}), ...(newBiz ? { business_name: biz } : {}), ...(touched('years') ? { years_exp: yearsOf(f) } : {}),
    ...(touched('service_polygon') ? serviceArea(f) : {}), ...(touched('area') ? { area: str(f, 'area', 60) } : {}),
    ...(touched('bio') ? { bio: str(f, 'bio', 300) } : {}), ...(touched('experience') ? { experience: str(f, 'experience', 2000) || null } : {}),
    ...(touched('skills') ? { skills: skillsOf(f) } : {}), ...(touched('languages') ? { languages: langsOf(f) } : {}),
    // The pro's own word about insurance (kept as insurance_claimed; the mark "checked" is NovaFides's).
    ...(touched('insured') ? { insured: Boolean(f.get('insured')) } : {}),
    ...(touched('uniform') ? { uniform_color: uniform } : {}), ...(touched('figure_url') ? { figure_url: figure } : {}),
    // the full-height photo sets its own glow colour; without it the page uses the work-clothes colour
    ...(touched('uniform') || touched('figure_url') ? { accent: figure ? (fg.accent ?? (cur.figure_url ? cur.accent : accentFromUniform(uniform))) : accentFromUniform(uniform) } : {}),
    ...(touched('photo') && (newPhoto ? ownPhotoUrl(newPhoto, me.id) : f.get('photo_removed') === '1') ? { photo_url: newPhoto || null } : {}),
  };
  const { error } = Object.keys(patch).length ? await sb.from('pros').update(patch).eq('id', me.id) : { error: null };
  if (error) return { error: cleanWordsError(error.message) ?? AGAIN };
  // Keep job counters: services that are no longer offered are switched off, not deleted.
  const gone = (svcs ?? []).filter((x) => (x.active || x.needs_approval) && !(x.service_id in jobs.svc)).map((x) => x.service_id);
  if (gone.length && (await sb.from('pro_services').update({ active: false, needs_approval: false }).eq('pro_id', me.id).in('service_id', gone)).error) return { error: AGAIN };
  if (services.length) {
    const { error: e3 } = await sb.from('pro_services').upsert(services.map((x) => { const wait = !licOk && needsLicense(x); return { ...x, pro_id: me.id, active: !wait, needs_approval: wait }; }), { onConflict: 'pro_id,service_id' });
    if (e3) return { error: AGAIN };
  }
  const ce = customEdited ? await saveCustom(sb, custom, trade) : null;
  if (ce) return { error: ce };
  if (JSON.stringify(week.week) !== JSON.stringify(saved.week)) { const bad = await saveWeek(sb, me.id, week.week, week.mine); if (bad) return { error: bad }; }
  const later = (part: string, keys: string[]) => (keys.some((k) => !touched(k) && (saved.text[k] ?? '') !== (was.text[k] ?? '')) ? [part] : []);
  const newer = [...later('About you', ['name', 'business_name', 'years', 'languages', 'bio', 'experience', 'skills']), ...later('Service area on the map', ['area', 'service_polygon']),
    ...later('Photo and page color', ['uniform', 'figure_url', 'photo']), ...(jobs.newer ? ['Services and your prices'] : []), ...(week.newer ? ['Working hours'] : [])];
  return { saved: true, ...(newer.length ? { newer } : {}) };
}

/** The same checks at sign-up and in an edit of a company page, each refusal in words (the database keeps to the same limits:
 *  public.company_limits and companies_clean_words). `changed`: only a changed text is checked, as in the database. */
function companyProblem(f: FormData, changed: (k: 'name' | 'city' | 'since' | 'warranty' | 'about') => boolean = () => true): string | null {
  const v = (k: 'name' | 'city' | 'since' | 'warranty' | 'about', max?: number) => (changed(k) ? str(f, k, max) : '');
  const name = v('name', 500), since = v('since'), warranty = v('warranty'), year = pacificParts(new Date()).y;
  if (changed('name') && name.length < 3) return 'Enter the company name.';
  if (name.length > 80) return 'The company name is up to 80 letters: make it shorter.';
  if (badText([name, v('about', 2000), v('city', 60)].join(' '))) return 'Please remove rude or offensive words. Clients see this text.';
  if (nonLatin([name, v('city', 60)].join(' ')) || notEnglish(v('about', 2000))) return ENGLISH_ONLY;
  if (since && !(/^\d{4}$/.test(since) && Number(since) >= 1850 && Number(since) <= year)) return 'Check the year the company started: four digits, not later than this year.';
  if (warranty && !(/^\d{1,3}$/.test(warranty) && Number(warranty) <= 120)) return 'The labor warranty is from 0 to 120 months.';
  return null;
}
/** A refusal of the database in words. */
const companyError = (msg: string): string => (/company: check the year/.test(msg) ? 'Check the year the company started: four digits, not later than this year.'
  : /company: check the warranty/.test(msg) ? 'The labor warranty is from 0 to 120 months.' : /company: check the name/.test(msg) ? 'Enter the company name.' : cleanWordsError(msg) ?? AGAIN);
/** What a form changes of a company that stands there already: only what was changed on that page (lib/company-known). */
function companyPatch(f: FormData, uid: string, mine: (k: keyof CompanyKnown) => boolean): Record<string, unknown> {
  const logo = str(f, 'logo_url', 500);
  return {
    ...(mine('name') ? { name: str(f, 'name', 80) } : {}), ...(mine('city') ? { city: str(f, 'city', 60) } : {}), ...(mine('about') ? { about: str(f, 'about', 800) } : {}),
    ...(mine('since') ? { since_year: Number(str(f, 'since')) || null } : {}), ...(mine('warranty') ? { warranty_months: Number(str(f, 'warranty')) || 0 } : {}),
    ...(mine('accent') ? { accent: isHex(f.get('accent')) ? String(f.get('accent')) : '#B57A50' } : {}),
    ...(mine('base') ? { base_theme: ['dark', 'graphite', 'light', 'teal'].includes(str(f, 'base')) ? str(f, 'base') : 'dark' } : {}),
    ...(mine('logo') && (logo ? ownPhotoUrl(logo, uid) : f.get('logo_removed') === '1') ? { logo_url: logo || null } : {}), // (no picture: “Remove the logo”)
  };
}

export async function registerCompany(_p: JoinState, f: FormData): Promise<JoinState> {
  const name = str(f, 'name', 80), trade = str(f, 'trade') as Trade, license = licenseDigits(f);
  const accent = isHex(f.get('accent')) ? String(f.get('accent')) : '#B57A50';
  const base = ['dark', 'graphite', 'light', 'teal'].includes(str(f, 'base')) ? str(f, 'base') : 'dark';
  const cp = companyProblem(f); if (cp) return { error: cp };
  if (!f.get('agree')) return { error: 'Please confirm your licenses and agree to the Terms of Use.' };
  if (!Object.hasOwn(TRADES, trade)) return { error: 'Choose the main trade.' };
  // A company is a team, and a team needs a CSLB license even for small jobs (CSLB bulletin 24-07), whatever the trade.
  // Without a license one person joins as a pro with a business name (see the note on the company sign-up page).
  if (!license) return { error: 'A CSLB license number is required.' };
  if (license && !/^\d{5,8}$/.test(license)) return { error: 'A CSLB license number has 5 to 8 digits.' };
  if (!isLive()) return { demo: true };

  const me = await getMe();
  if (!me) redirect('/login?next=/join/company');
  if (otherNow(f, me.id)) return { error: OTHER_NOW };
  // The company of this person stands there already: made by the first press of this very form, whose answer was lost, maybe, and changed in the form since. Then this press goes on with it: what was
  // changed here since that press is written (the number and the city of the second press were gone without a word), and what was corrected on another device meanwhile stays as it is. An older one is
  // changed on its own page, and so is one that was registered in another tab: this form does not know what was changed there since.
  const mine = me.companies.find((c) => c.role !== 'technician'), sent = mine && pressedAgain(f) ? companyWas(f) : null;
  if (mine && (mine.role !== 'owner' || mine.status !== 'pending' || !sent)) redirect('/business');
  if (!mine && me.companies.length) return { error: 'You already work as a technician in a company team. One account works in one company.' };
  const sb = await supabaseServer();
  if (mine && sent) {
    const { data: cur, error: e0 } = await sb.from('companies').select('created_at, trade, name, city, since_year, warranty_months, about, accent, base_theme, logo_url, license_no').eq('id', mine.id).maybeSingle();
    if (e0) return { error: failed(e0, AGAIN) };
    if (!cur || Date.parse(cur.created_at) < Date.now() - 36e5) redirect('/business');
    const changed = companyChanges(companyFromForm(f), sent, companyFromRow(cur)).mine, patch = { ...companyPatch(f, me.id, changed), ...(changed('license') ? { license_no: license } : {}) };
    const { error } = Object.keys(patch).length ? await sb.from('companies').update(patch).eq('id', mine.id) : { error: null };
    if (error) return { error: failed(error, companyError(error.message)) };
    if (me.role === 'client') await sb.rpc('become', { new_role: 'company' });
    await rememberEntry('company');
    redirect(`/business?joined=${cur.trade !== trade ? cur.trade : '1'}`); // (the trade stays as at the first press, only NovaFides changes it: that page says so)
  }
  const logoUrl = str(f, 'logo_url', 500);
  const logo = logoUrl && ownPhotoUrl(logoUrl, me.id) ? logoUrl : null;
  // One step of the database makes the company and puts its owner into the team (0109, owner_in_team).
  const { error } = await insertWithSlug('companies', name, (slug) => sb.from('companies').insert({ slug, trade, name, accent, base_theme: base, logo_url: logo,
    city: str(f, 'city', 60), license_no: license, since_year: Number(str(f, 'since')) || null, warranty_months: Number(str(f, 'warranty')) || 0, about: str(f, 'about', 800), owner_id: me.id }));
  // Another tab was quicker at this very moment, or this person has just become the manager of a company: one person has one company, and its page shows how it stands.
  if (error?.code === '23505' && /companies_one_owner|company_members_one_office/.test(error.message)) redirect('/business');
  if (error) return { error: failed(error, companyError(error.message)) };
  if (me.role === 'client') await sb.rpc('become', { new_role: 'company' });
  await rememberEntry('company');
  redirect('/business?joined=1');
}

export async function updateCompany(_p: JoinState, f: FormData): Promise<JoinState> {
  if (!isLive()) return { demo: true };
  const me = await getMe();
  if (!me) redirect('/login?next=/business/profile');
  if (otherNow(f, me.id)) return { error: OTHER_NOW };
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) redirect('/join/company');
  // Only the owner changes the page: the database changes nothing for a manager, and says nothing about it.
  if (co.role !== 'owner') return { error: 'Only the owner changes the company page.' };
  const sb = await supabaseServer();
  // Only what was changed on this page is written (lib/company-known), and the answer names the parts that are newer on the site.
  const { data: cur, error: e0 } = await sb.from('companies').select('name, city, since_year, warranty_months, about, accent, base_theme, logo_url').eq('id', co.id).maybeSingle();
  if (e0 || !cur) return { error: AGAIN };
  const saved = companyFromRow(cur), { mine, newer } = companyChanges(companyFromForm(f), companyWas(f) ?? saved, saved);
  const cp = companyProblem(f, mine); if (cp) return { error: cp };
  const patch = companyPatch(f, me.id, mine);
  if (Object.keys(patch).length) {
    const { data: done, error } = await sb.from('companies').update(patch).eq('id', co.id).select('id');
    if (error || !done?.length) return { error: error ? companyError(error.message) : AGAIN };
  }
  return { saved: true, ...(newer.length ? { newer } : {}) };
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
