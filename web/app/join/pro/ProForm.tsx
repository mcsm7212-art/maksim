'use client';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';

// The map comes with a search line, buttons and a note: 525 px on a computer, 630-700 on a phone. Their place is kept while they load,
// else the cards below move down under the finger, and "add your photo" does not land on the photo.
const ServiceAreaMap = dynamic(() => import('@/components/ServiceAreaMap'), { ssr: false, loading: () => <div style={{ minHeight: 'max(525px, 828px - 43vw)' }}><div className="sa-map" /></div> });
import { licenseNeeded, marketMid, priceUnit, roundPrice, SERVICES, TRADES, usd, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { accentFromUniform } from '@/lib/colors';
import Figure from '@/components/Figure';
import Icon from '@/components/Icon';
import FormDraft, { ClearBtn, SavedMeanwhile } from '@/components/FormDraft';
import FormSteps from '@/components/FormSteps';
import CustomServices from '@/components/CustomServices';
import Phrase from '@/components/Phrase';
import TradeRequest from '@/components/TradeRequest';
import WeekHours from '@/components/WeekHours';
import GroupAll from '@/components/GroupAll';
import PageOf from '@/components/PageOf';
import PhotoPicker from '@/components/PhotoPicker';
import FigureField from '@/components/FigureField';
import ProPreview, { type PreviewData } from '@/components/ProPreview';
import { checkLicense, registerPro, updatePro } from '../actions';
import { handyRule, leastCost } from '@/lib/pro-price';
import { ownNeedsLicense, priceWrong } from '../own-jobs';
import { typedPrice } from '@/lib/money';
import CslbMark, { type CslbAuto } from '@/components/CslbMark';
import { namesMatch } from '@/lib/names';
import { EXT_SITES } from '@/lib/ext-sites';
import { badText, ENGLISH_ONLY, nonLatin, notEnglish } from '@/lib/clean-words';
import { CLAIM_ERROR, HIDDEN_TEXT_NOTE, LANG_CLAIM_ERROR, LETTERS_ERROR, NAME_CLAIM_ERROR, TEXT_CLAIM_ERROR, TEXT_LETTERS_ERROR, TRADE_CLAIM_ERROR, claimsLicense, lookAlikeLetters, oddLetters, textClaimsLicense } from '@/lib/claims';
import { useLang, useT } from '@/components/I18n';
import { groupName, svcName } from '@/lib/i18n-base';
import { sendKeeping } from '@/lib/keep-form';
import { careful } from '@/lib/careful';
import { knownFromForm, MAX_SKILLS, NO_UNIFORM, type Known } from '@/lib/profile-known';
import type { LicenseInfo } from '@/lib/license-of';
import { HOURS_WRONG, NO_DAY, weekOf } from '@/lib/week-hours';
import { areaText, firstArea } from '@/lib/area';
import { unsent } from '@/lib/drafts';

/** Why the jobs that need a license wait, saved and hidden from clients: the pro's number is being checked, their license has ended, or
 *  the one of their company is not checked now. `all`: above the list, `one`: under each such job. */
export type LicenseWait = 'check' | 'ended' | 'company';
const WAITS: Record<LicenseWait, { all: [string, string]; one: [string, string] }> = {
  check: { all: ['⏳', 'Your license is being checked. Jobs marked “waiting” are saved now and shown to clients after the admin approves your license.'], one: ['⏳', 'Waiting for the admin to approve your license'] },
  ended: { all: ['⚠', 'Your license has ended: it is not active in the official CSLB list. The jobs that need it stay saved, but clients do not see them. Renew it with CSLB, then press “Check again” above.'], one: ['🔒', 'Hidden from clients: your license has ended'] },
  company: { all: ['⏳', 'The license of your company is not checked now. The jobs that need it stay saved, and clients see them once it is checked.'], one: ['⏳', 'Hidden until your company’s license is checked'] },
};

/** Under the name and over the photo, while NovaFides' mark for the ID stands: it goes with either of them (0112). */
const ID_FITS = 'The “ID checked” mark is for this name and this photo. If you change one of them, the mark goes off until NovaFides checks your ID again.';

/** Under a profile field: why the text cannot be saved, or that clients do not see an older text now. */
function FieldNote({ err, hidden }: { err?: string; hidden?: boolean }) {
  const tt = useT();
  if (err) return <span className="err xs" role="alert">{tt(err)}</span>;
  return hidden ? <span className="err xs" role="status">{tt(HIDDEN_TEXT_NOTE)}</span> : null;
}

export interface ProInitial {
  name: string; trade: Trade; customTrade?: string | null; years: number; area: string; languages: string; bio: string; experience: string; skills: string;
  /** The saved skills as stored (one may hold a comma when it was saved another way): an edit checks only new ones. */
  skillList?: string[];
  /** The saved languages as stored: an edit checks only new ones, like the server. */
  languageList?: string[];
  /** The name a one-person business works under; inCompany: a company technician (works under the company's name). */
  businessName?: string | null; inCompany?: boolean; companyName?: string;
  /** The saved name and business name say "licensed" or "contractor", as the server checked them (it has every pattern;
   *  an old iPhone cannot run them all, and the first screen must be the same there). */
  nameClaims?: boolean; businessNameClaims?: boolean;
  /** what the site has saved, compared with the form on saving (lib/profile-known) */ known: Known;
  /** the marks at the top of the public page */ marks: LicenseInfo & { unchecked: boolean };
  /** how many public reviews the page has */ reviews: number; /** the pro's smallest job and visit fee ("My terms for clients") */ minJob?: number | null; tripFee?: number | null;
  /** jobs finished here: all of them, and by the job of the list */ jobsDone?: number; done?: Record<string, number>;
  /** NovaFides compared this name and this photo with an ID: a change of one of them takes the mark off (0112) */ idChecked?: boolean;
  /** the pro's own word; `insuranceSeen`: NovaFides saw the paper (said in words, with the date), then there is no box */ insured: boolean; insuranceSeen?: string | null; licensed?: boolean; /** no license counts now, and this is why the jobs that need one wait */ licenseWait?: LicenseWait; custom?: { name: string; price: number | null; category?: string | null }[]; figure?: string | null; figureAccent?: string | null; baseLat?: number | null; baseLng?: number | null; radius?: number | null; polygon?: [number, number][] | null; uniform: string | null; photo: string | null; tiers: string[]; services: Record<string, number | null>; days: number[]; start: string; end: string; hours?: Record<number, { start: string; end: string }>;
}


export default function ProForm({ uid, invite, companyName, initial, prefill, oneBusiness, friend }: { /** whose page this is */ uid?: string; /** the colleague whose link brought the pro here */ friend?: { code: string; name: string }; invite?: string; companyName?: string; initial?: ProInitial; prefill?: { name?: string; trade?: string; area?: string; years?: number; nameClaims?: boolean; /** the office filled it in */ office?: boolean }; oneBusiness?: boolean }) {
  const edit = Boolean(initial); const tt = useT(); const lang = useLang();
  const [state, action, pending] = useActionState(careful(edit ? updatePro : registerPro), undefined);
  // What this page last knew as saved (the hidden field `was`): what it opened with, then what a save sent, once it went
  // through. Only what was changed here is written, so a page left open elsewhere never puts older prices or hours back.
  const [known, setKnown] = useState(initial?.known); const sent = useRef<Known | null>(null);
  useEffect(() => { const k = sent.current; if (state?.saved && k) { sent.current = null; setKnown((c) => (c ? { ...k, text: { ...c.text, ...k.text } } : c)); } }, [state]);
  // Empty until the pro chooses it: a trade nobody looked at made a handyman a plumber, and only the team can change it later.
  const [trade, setTrade] = useState<Trade | ''>(initial?.trade ?? (prefill?.trade as Trade | undefined) ?? '');
  // The pro's own trade (not one of the four): only this pro sees it; its jobs are made in "Your jobs and prices".
  const [ownTrade, setOwnTrade] = useState<string | null>(initial?.customTrade ?? null);
  const OWN_KEY = 'nf_draft_pro-new_trade';
  useEffect(() => {
    if (edit) return;
    try {
      const n = unsent.getItem(OWN_KEY); if (!n) return; setOwnTrade(n);
      if ((JSON.parse(unsent.getItem('nf_draft_pro-new') ?? '{}') as Record<string, unknown>)['trade=other']) setTrade('other');
    } catch { /* storage off */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // (a trade added or taken away changes no field the draft listens to: once it is on the screen, the form says so itself)
  const formRef = useRef<HTMLFormElement>(null); const tell = () => setTimeout(() => formRef.current?.dispatchEvent(new Event('change')), 0);
  const addOwnTrade = (n: string) => { setOwnTrade(n); setTrade('other'); try { unsent.setItem(OWN_KEY, n); } catch { /* storage off */ } tell(); };
  const dropOwnTrade = () => { setOwnTrade(null); if (trade === 'other') setTrade(''); try { unsent.removeItem(OWN_KEY); } catch { /* storage off */ } tell(); };
  const [uniform, setUniform] = useState(initial?.uniform ?? NO_UNIFORM);
  const [name, setName] = useState(initial?.name ?? prefill?.name ?? '');
  const [biz, setBiz] = useState(initial?.businessName ?? '');
  const [photo, setPhoto] = useState<string | null>(initial?.photo ?? null);
  const I = initial;
  const groups = useMemo(() => {
    const m = new Map<string, typeof SERVICES>();
    SERVICES.filter((s) => s.trade === trade).forEach((s) => m.set(s.group, [...(m.get(s.group) ?? []), s]));
    return [...m];
  }, [trade]);
  const [figAccent, setFigAccent] = useState<string | null>(I?.figure ? I?.figureAccent ?? null : null);
  const accent = figAccent ?? accentFromUniform(uniform);
  // California: a CSLB license is needed for jobs of $1,000 or more (labor + materials) or that need a permit.
  const [licText, setLicText] = useState('');
  // Compare the typed number with the CSLB list while the pro types (a hint; the admin still checks).
  const [licAuto, setLicAuto] = useState<CslbAuto>(null); const [checkedFor, setCheckedFor] = useState('');
  const [review, setReview] = useState(true); // send the number to the admin when the automatic check did not confirm it
  // A handyman takes jobs under $1,000 without a permit, which need no license: there is no field for a number. Nor is there one
  // before the trade is chosen: the class of the license depends on it.
  const licDigits = !trade || trade === 'handyman' ? '' : licText.replace(/\D/g, ''); const licValid = /^\d{5,8}$/.test(licDigits);
  // "checking" until the answer for exactly this number (and trade) has come back: no flash of a result in between
  const checking = licValid && !edit && !invite && checkedFor !== `${licDigits}/${trade}`;
  useEffect(() => {
    if (!licValid || edit || invite) { setLicAuto(null); return; }
    let live = true;
    const id = setTimeout(async () => { const r = (await checkLicense(licDigits, trade).catch(() => null)) as CslbAuto; if (live) { setLicAuto(r); setCheckedFor(`${licDigits}/${trade}`); } }, 500);
    return () => { live = false; clearTimeout(id); };
  }, [licDigits, licValid, trade, edit, invite]);
  const found = checking ? null : licAuto; // (the answer for the number before says nothing about this one)
  // found in CSLB but in someone else's name: not accepted for an independent pro (no manual check either)
  const nameBad = Boolean(found && !['not_found', 'no_list'].includes(found.result) && !namesMatch(name, found.name, found.name2));
  const autoOk = found?.result === 'ok' && !nameBad;
  // The number stays out only when the pro unticked the box, and then the form says so (the hidden field license_skip). Sent
  // while the look-up still runs, after it failed or without scripts, a number always goes to the check.
  const skip = licValid && !autoOk && !nameBad && !review;
  // licensed: confirmed (company technician, or a checked license when editing). pending: a number waits for the admin;
  // then license jobs may be chosen, but they stay hidden from clients until the admin approves the license. No license covers
  // the bigger jobs of a handyman, not the one of their company either (job_licensed): those are red for them.
  const licensed = trade !== 'handyman' && (Boolean(invite) || (edit && Boolean(I?.licensed)));
  // A person's name never says "licensed" (a checked license is its own badge); a business name may, with a checked license.
  // Only a changed name is checked, like on the server and in the database.
  const canClaim = edit && Boolean(I?.licensed);
  // The names the form starts with use the server's answer (an old iPhone cannot run every pattern, and the first screen
  // must be the same as the server's); a name typed here is checked here.
  const claimsAt = (v: string, start: string, known: boolean | undefined) => (v === start && known !== undefined ? known : claimsLicense(v));
  const claimName = name.trim() !== (I?.name ?? '') && claimsAt(name, I?.name ?? prefill?.name ?? '', I ? I.nameClaims : prefill?.nameClaims);
  const claimBiz = !canClaim && biz.trim() !== (I?.businessName ?? '') && claimsAt(biz, I?.businessName ?? '', I?.businessNameClaims);
  // A saved business name that says "licensed" while there is no checked license (it expired): clients do not see it.
  const bizHidden = !canClaim && biz.trim() === (I?.businessName ?? '') && Boolean(I?.businessNameClaims);
  const wait = licensed ? undefined : edit ? I?.licenseWait : licValid && !nameBad && !skip ? 'check' : undefined, licWait = Boolean(wait);
  const waitSays = (k: 'all' | 'one') => (wait ? `${WAITS[wait][k][0]} ${tt(WAITS[wait][k][1])}` : undefined);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const needsLic = (s: (typeof SERVICES)[number]) => licenseNeeded(s, typedPrice(prices[s.id] ?? I?.services[s.id]));
  const [figure, setFigure] = useState<string | null>(I?.figure ?? null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [flipBusy, setFlipBusy] = useState(false);
  const mirrorFig = useRef<(() => Promise<void>) | null>(null);
  // One preview tag per skill as the page will show it: an unchanged field is the saved list as it is (a saved skill may
  // hold a comma; the page shows all of them), typed text split at commas, as the server saves it.
  const skillItems = (v: string) => (edit && I?.skillList && v.trim() === (I.skills ?? '').trim() ? I.skillList : v.split(',').map((x) => x.trim()).filter(Boolean));
  // Languages: changed text is cut at 120 letters before it is split, as the server does.
  const langItems = (v: string) => (edit && I?.languageList && v.trim() === (I.languages ?? '').trim() ? I.languageList : v.trim().slice(0, 120).split(',').map((x) => x.trim()).filter(Boolean));
  // after "Mirror" the window shows the picture as it is by then (not the one of the press), unless it was closed meanwhile
  const showAgain = useRef(() => {}); showAgain.current = () => { if (preview) openPreview(); };
  function openPreview() {
    const f = new FormData(formRef.current ?? undefined); const v = (k: string) => String(f.get(k) ?? '');
    // The three jobs at the top of the page, chosen as in app/pro/[slug]: those with the pro's own price first, others with no
    // number (the usual price of the area is never shown to clients as the pro's); among them the ones done here most. A job that
    // waits for the license, or costs $1,000 or more by the pro's smallest job without one, is not on the page.
    const terms = { minJob: I?.minJob }, big = (I?.minJob ?? 0) >= 1000;
    const own = f.getAll('custom_name').map(String).map((n, i) => ({ id: `own-${i}`, name: n.trim(), price: typedPrice(f.getAll('custom_price')[i]) || null, per: '', own: true, done: 0 })).filter((x) => x.name.length >= 3 && (licensed || (!big && !ownNeedsLicense(x))));
    const jobs = SERVICES.filter((x) => x.trade === trade && f.get(`svc_${x.id}`) && (licensed || !licenseNeeded(x, leastCost(terms, x, typedPrice(v(`price_${x.id}`)) || null))))
      .map((x) => { const price = typedPrice(v(`price_${x.id}`)) || null, per = price && priceUnit(x); return { id: x.id, name: svcName(x, lang), price, per: per ? ` ${tt(per)}` : '', own: false, done: I?.done?.[x.id] ?? 0 }; })
      .concat(own).sort((a, b) => Number(b.price != null) - Number(a.price != null) || b.done - a.done).slice(0, 3);
    // As clients see it: text that claims a license there is no check for is left out (like on the pro's page).
    // Unchanged skills are shown as saved, one tag each (a skill saved another way may hold a comma).
    const seen = (x: string) => (canClaim || !textClaimsLicense(x) ? x : '');
    // The marks at the top of the page: those of the saved profile, or those a new one gets (a technician's page shows the
    // company's license, which this form does not know).
    const marks = I?.marks ?? { unchecked: true, license: null, state: licWait ? 'pending' as const : 'none' as const, company: false };
    setPreview({ marks: { ...marks, hideLicense: Boolean(invite) }, reviews: I?.reviews, minJob: I?.minJob, tripFee: I?.tripFee ?? null, jobsDone: I?.jobsDone, name: v('name'), company: invite ? companyName ?? '' : initial?.inCompany ? initial.companyName ?? '' : undefined, businessName: !invite && !initial?.inCompany && (canClaim || !claimsLicense(v('business_name'))) ? v('business_name').trim() : '', trade: trade || 'other', customTrade: !trade ? tt('Your trade') : ownTrade && (canClaim || !claimsLicense(ownTrade)) ? ownTrade : undefined, area: seen(edit && v('area').trim() === (I?.area ?? '').trim() ? v('area') : v('area').trim().slice(0, 60)), years: Number(v('years')) || 0, languages: langItems(v('languages')).filter((x) => x.trim() && !claimsLicense(x) && !lookAlikeLetters(x)).join(', '), bio: seen(v('bio')), experience: seen(v('experience')), skills: skillItems(v('skills')).filter((x) => x && seen(x)), photo, figure, accent, jobs });
  }
  // What still stops "Create my profile": shown when the pointer is over the disabled button.
  const [missing, setMissing] = useState<string[]>([]); const [tap, setTap] = useState(false);
  // A problem in the own trade, description, experience, skills or area (shown under the field; only new or changed text
  // counts, like on the server), and older text clients do not see now (it claims a license there is no check for).
  const [textErr, setTextErr] = useState<Record<string, string>>({});
  const [textNote, setTextNote] = useState<string[]>([]);
  const recheck = () => {
    const f = formRef.current; if (!f) return;
    const m: string[] = [];
    if ((f.querySelector<HTMLInputElement>('input[name=name]')?.value.trim().length ?? 0) < 3) m.push('Your name (at least 3 letters)');
    if (!trade) m.push('Choose your trade');
    if (f.querySelector('.sv-row.lic input[type=checkbox]:checked')) m.push(trade === 'handyman' ? 'Jobs marked red need a CSLB license: untick them or lower the price' : 'Jobs marked red need a CSLB license: untick them, lower the price, or add your license number');
    // a price of a ticked job that cannot be read (said under the job too)
    for (const e of new Set([...f.querySelectorAll<HTMLElement>('.sv-row[data-odd]')].filter((x) => x.querySelector('input[type=checkbox]:checked')).map((x) => x.dataset.odd!))) m.push(e);
    // an own job that cannot be saved as it is: its name is too short or stands in the list already, or it needs a license (said under the job too)
    for (const e of new Set([...f.querySelectorAll<HTMLElement>('.cs-row[data-bad]')].flatMap((x) => x.dataset.bad!.split('\n')))) m.push(e);
    const week = weekOf(new FormData(f)); if (!week) m.push(HOURS_WRONG); else if (!Object.keys(week).length) m.push(NO_DAY);
    const val = (sel: string) => [...f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(sel)].map((x) => x.value).join(' ');
    if (badText(val('input[name=name], input[name=business_name], textarea[name=bio], textarea[name=experience], input[name=skills], input[name=custom_trade], input[name=custom_name], .cs-cat-h input'))) m.push('Please remove rude or offensive words. Clients see this text.');
    // Everything clients read is in English; the site translates only its own menus.
    if (nonLatin(val('input[name=name], input[name=business_name], input[name=area], input[name=languages]')) || [...f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea[name=bio], textarea[name=experience], input[name=skills], input[name=custom_trade], input[name=custom_name], .cs-cat-h input')].some((x) => notEnglish(x.value))) m.push(ENGLISH_ONLY);
    const now = (n: string) => f.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name=${n}]`)?.value ?? '';
    // Names, business names and own trades: Latin letters, digits and common signs (like the database).
    if ((now('name').trim() !== (I?.name ?? '') && oddLetters(now('name'))) || (now('business_name').trim() !== (I?.businessName ?? '') && oddLetters(now('business_name')))
      || (!edit && oddLetters(now('custom_trade')))) m.push(LETTERS_ERROR);
    if (now('business_name').trim() && now('business_name').trim().length < 3) m.push('A business name has at least 3 letters.');
    if (claimName) m.push(NAME_CLAIM_ERROR);
    if (claimBiz) m.push(CLAIM_ERROR);
    // A new profile is checked whole; an edit only in new text, and of the skills only the new ones (like on the server).
    const was: Record<string, string> = edit ? { custom_trade: I?.customTrade ?? '', bio: I?.bio ?? '', experience: I?.experience ?? '', skills: I?.skills ?? '', area: I?.area ?? '', languages: I?.languages ?? '' } : { custom_trade: '', bio: '', experience: '', skills: '', area: '', languages: '' };
    const items = (n: string, v: string) => (n === 'skills' ? v.split(',').map((x) => x.trim()).filter(Boolean) : n === 'languages' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v.trim() ? [v] : []);
    // Old skills and languages are compared one by one as saved, like on the server (a saved one may hold a comma).
    const old = (n: string) => (n === 'skills' && edit && I?.skillList ? I.skillList : n === 'languages' && edit && I?.languageList ? I.languageList : items(n, was[n]));
    const fresh = (n: string) => (now(n).trim() === was[n].trim() ? [] : items(n, now(n)).filter((x) => !old(n).includes(x)));
    const errs: Record<string, string> = {}, notes: string[] = [];
    // the own trade is a name: every license word counts (it is in the form only while the own trade is chosen)
    if (!canClaim && fresh('custom_trade').some((x) => claimsLicense(x))) errs.custom_trade = TRADE_CLAIM_ERROR;
    else if (edit && !canClaim && claimsLicense(now('custom_trade'))) notes.push('custom_trade');
    for (const n of ['bio', 'experience', 'skills', 'area']) {
      if (fresh(n).some((x) => lookAlikeLetters(x))) errs[n] = TEXT_LETTERS_ERROR;
      else if (!canClaim && fresh(n).some((x) => textClaimsLicense(x))) errs[n] = TEXT_CLAIM_ERROR;
      else if (edit && !canClaim && (n === 'skills' && now(n).trim() === was[n].trim() ? old(n) : items(n, now(n))).some((x) => textClaimsLicense(x))) notes.push(n);
    }
    const over = items('skills', now('skills')).length - MAX_SKILLS;
    if (!errs.skills && over > 0 && fresh('skills').length) errs.skills = tt('You can list up to 12 skills. Take out {n}.', { n: over });
    // Languages list only languages, for everyone (no license words, no letters that only look Latin).
    if (fresh('languages').some((x) => claimsLicense(x) || lookAlikeLetters(x))) errs.languages = LANG_CLAIM_ERROR;
    setTextErr((cur) => (JSON.stringify(cur) === JSON.stringify(errs) ? cur : errs));
    setTextNote((cur) => (cur.join('|') === notes.join('|') ? cur : notes));
    for (const e of new Set(Object.values(errs))) m.push(e);
    if (!edit && !f.querySelector<HTMLInputElement>('input[name=agree]')?.checked) m.push('Tick the box to agree to the Terms of Use');
    setMissing((cur) => (cur.join('|') === m.join('|') ? cur : m));
  };
  useEffect(() => { const id = setTimeout(recheck, 0); return () => clearTimeout(id); });
  useEffect(() => { const q = (n: string) => formRef.current?.querySelector<HTMLInputElement>(`input[name=${n}]`)?.value; const v = q('name'), l = q('license'); if (v) setName(v); if (l) setLicText(l); }, []);
  const area = areaText(firstArea(I?.polygon, I?.baseLat, I?.baseLng, I?.radius)); // (the map itself comes after the page)
  const areaRef = useRef<HTMLInputElement>(null); const areaAuto = useRef(!I?.area && !prefill?.area);
  const onTown = (town: string) => {
    const el = areaRef.current;
    if (!el || (!areaAuto.current && el.value.trim())) return;
    el.value = town.slice(0, 60);
    el.dispatchEvent(new Event('input', { bubbles: true })); // keep the town with this tab's draft, even if Save fails
    areaAuto.current = true;
  };

  return (
    // A wrong price in a folded group: the group opens, so the browser can show its hint at the field (it cannot in a folded one).
    <form ref={formRef} action={action} onSubmit={(e) => sendKeeping(e, (fd) => { sent.current = knownFromForm(fd); action(fd); })} inert={pending} data-flush className="list" onInput={() => setTimeout(recheck, 0)} onChange={() => setTimeout(recheck, 0)}
      onInvalidCapture={(e) => (e.target as HTMLElement).closest('details')?.setAttribute('open', '')}>
      <PageOf uid={uid} />
      <SavedMeanwhile form={formRef} id={edit ? 'pro-edit' : 'pro-new'} photo={I?.figure ?? I?.photo} area={area} />
      <FormSteps form={formRef} fresh={!edit} />
      {known && <input type="hidden" name="was" value={JSON.stringify(known)} />}
      {invite && <input type="hidden" name="invite" value={invite} />}
      {friend && !edit && <div className="note"><b>{tt('{name} invited you.', { name: friend.name })}</b><label className="chk" style={{ marginTop: 6 }}><input type="checkbox" name="by" value={friend.code} defaultChecked /> {tt('Be friends with {name} when my profile is checked', { name: friend.name.split(' ')[0] })}</label></div>}
      {oneBusiness && !invite && !edit && <div className="note">{tt('One-person business without a CSLB license: fill in your name as clients see it, then your business name. You do every job yourself: under $1,000 in total and without a permit.')}</div>}
      {companyName && <div className="note">{tt("You are joining")} <b>{companyName}</b> {tt("as a technician.")}{prefill?.office ? ` ${tt("The office filled in the basics: check them, add your real photo and your services.")}` : ""}</div>}
      <div className="card formcard" data-step={tt('About you')} data-filled={trade ? undefined : 'no'} style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt("About you")}</h2>
        <span className="mu xs">✎ {tt("Write your profile in English: most clients in the Bay Area read English.")}</span>
        {!edit && <div className="note xs">⏱ {tt('To create the profile you only need your name and trade. Photo, services, prices, map and work photos can be added now or later in your account.')}</div>}
        <div className="row2">
          <label className="f">{tt("Name clients see")}<span className="fieldwrap"><input className="inp" name="name" required maxLength={60} defaultValue={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="Mike Reyes" autoComplete="name" /></span>{claimName && <span className="err xs" role="alert">{tt(NAME_CLAIM_ERROR)}</span>}{I?.idChecked && <span className="mu xs">{tt(ID_FITS)}</span>}</label>
          {!invite && !I?.inCompany && <label className="f" id="business-name" style={{ scrollMarginTop: 150 }}><span>{tt('Business name')} <span className="mu xs">· {tt('optional')}</span></span><span className="fieldwrap"><input className="inp" name="business_name" maxLength={60} defaultValue={biz} onInput={(e) => setBiz(e.currentTarget.value)} placeholder="Bay Handy Services" autoComplete="organization" /><ClearBtn /></span>
            {claimBiz ? <span className="err xs" role="alert">{tt(CLAIM_ERROR)}</span> : bizHidden ? <span className="err xs" role="status">{tt('Clients do not see this business name now: it says “licensed” or “contractor”, and NovaFides has no checked license for you at the moment. Change the name, or have your license checked again.')}</span> : edit && oneBusiness ? <span className="note">{tt(known?.text.business_name ? 'You already have a pro page with a business name, so there is nothing to register. To change the name, write the new one here and save.' : 'You already have a pro page, so there is nothing to register: write your business name here and save. Clients will see it on your page instead of “Independent”.')}</span>
              : <span className="mu xs">{tt('If you work under a business name, clients see it on your page instead of “Independent”.')}</span>}</label>}
          <div className="f" id="trade" style={{ gridColumn: '1/-1', scrollMarginTop: 150 }} role="radiogroup" aria-label={tt("Trade")}><span className={trade ? 'mu' : undefined} style={{ display: 'block', fontSize: 13, fontWeight: trade ? undefined : 600, marginBottom: 6 }}>{tt(trade ? 'Trade' : 'Choose your trade')}</span>
            <div className="trade-pick">{TRADE_KEYS.map((t) => (
              <label key={t}><input type="radio" name="trade" value={t} required={!edit} checked={trade === t} disabled={edit && trade !== t} onChange={() => setTrade(t)} />
                <Icon name={TRADES[t].icon} size={18} /> {tt(TRADES[t].name)}</label>))}
              {ownTrade && <label className="own-trade"><input type="radio" name="trade" value="other" checked={trade === 'other'} disabled={edit && trade !== 'other'} onChange={() => setTrade('other')} />
                <Icon name="tool" size={18} /> {ownTrade}
                {!edit && <button type="button" className="own-x" onClick={(e) => { e.preventDefault(); dropOwnTrade(); }} title={tt('Remove')} aria-label={tt('Remove')}>✕</button>}</label>}
            </div>
            {ownTrade && trade === 'other' && <input type="hidden" name="custom_trade" value={ownTrade} />}
            <FieldNote err={textErr.custom_trade} hidden={textNote.includes('custom_trade')} />
            {edit && <span className="mu xs" style={{ display: 'block', marginTop: 6 }}>{tt('The trade cannot be changed here: a new trade needs a new check. If it is wrong, write to support@novafides.pro.')}</span>}
            {!edit && <TradeRequest onAdd={addOwnTrade} current={ownTrade} />}
          </div>
          {!invite && !edit && trade && trade !== 'handyman' && <label className="f"><span>{tt('CSLB license number')}{TRADES[trade].license ? ` (${TRADES[trade].license})` : ''} <span className="mu xs">· {tt('optional')}</span></span><span className="fieldwrap"><input className="inp" name="license" defaultValue={licText} onInput={(e) => setLicText((e.target as HTMLInputElement).value)} inputMode="numeric" placeholder="1234567" /><ClearBtn /></span>
            {checking && <span className="cslb-mark grey"><i className="spin" aria-hidden /> {tt('Checking the number in the CSLB list…')}</span>}
            {licValid && found && found.result !== 'no_list' && <CslbMark a={found} proName={name} />}
            {licValid && autoOk && <span className="xs">{tt('The admin will only compare the name on the license with your ID.')}</span>}
            {licValid && !autoOk && !nameBad && (!checking || skip) && <span className="lic-review">
              {!checking && <b className="sm">{tt('We could not confirm this number automatically.')}</b>}
              {skip && <input type="hidden" name="license_skip" value="1" />}
              <label className="chk"><input type="checkbox" name="license_review" value="1" checked={review} onChange={(e) => setReview(e.target.checked)} /> {tt('Send it to the NovaFides admin for a manual check')}</label>
              <span className="xs mu">{tt(review ? 'Until the admin approves it, jobs under $1,000 work right away; bigger jobs and jobs with a permit can be added now and are shown to clients after the approval.' : 'The number will not be saved: you take only jobs under $1,000 without a permit.')}</span>
            </span>}
            {licText && !licValid && <span className="err xs">{tt('A CSLB license number has 5 to 8 digits.')}</span>}
            <span className="mu xs">{tt(licWait ? 'Your page is public right away, marked “License not checked yet”. We check this number with CSLB: the name on the license must match your ID. Until then, and if the number is wrong, you take only jobs under $1,000 without a permit.' : 'No license? You can still join: you take jobs under $1,000 with materials, without a permit. Jobs that need a license are marked red below.')}</span></label>}
          <label className="f">{tt("Years of experience")}<span className="fieldwrap"><input className="inp" name="years" type="number" min={0} max={60} defaultValue={(I?.years ?? prefill?.years) || ''} inputMode="numeric" placeholder=" " /><ClearBtn /></span></label>
          <label className="f">{tt("Languages")}<span className="fieldwrap"><input className="inp" name="languages" defaultValue={I?.languages} maxLength={120} placeholder="English, Spanish" /><ClearBtn /></span><FieldNote err={textErr.languages} /></label>
        </div>
        <label className="f">{tt("Short intro (shown in search)")}<span className="fieldwrap"><textarea className="inp" name="bio" defaultValue={I?.bio} maxLength={300} placeholder={tt('What you are best at and how you work.')} style={{ minHeight: 70 }} /><ClearBtn /></span><FieldNote err={textErr.bio} hidden={textNote.includes('bio')} /></label>
        <label className="f">{tt("Your experience")}<span className="fieldwrap"><textarea className="inp" name="experience" defaultValue={I?.experience} maxLength={2000} placeholder={tt('Where you worked, for how long, what jobs you have done most. E.g. 9 years as a plumber, 4 on my own. Water heaters, repipes, sewer lines.')} /><ClearBtn /></span><FieldNote err={textErr.experience} hidden={textNote.includes('experience')} /></label>
        <label className="f">{tt('Your skills, separated by commas (up to 12)')}<span className="fieldwrap"><input className="inp" name="skills" defaultValue={I?.skills} maxLength={300} placeholder={tt('Tankless water heaters, Repipes, Leak detection')} /><ClearBtn /></span><FieldNote err={textErr.skills} hidden={textNote.includes('skills')} /></label>
        {I?.insuranceSeen ? <span className="sm">✓ {I.insuranceSeen} <span className="mu xs">{tt('If it ended or changed, write to support@novafides.pro.')}</span></span>
          : <label className="chk" style={{ alignItems: 'flex-start' }}><input type="checkbox" name="insured" defaultChecked={I?.insured} /> <span>{tt("I carry liability insurance")}<br /><span className="mu xs">{tt('Clients see it after NovaFides has seen the paper: we write to you and say how to show it.')}</span></span></label>}
      </div>
      <div className="card formcard" data-step={tt('Service area on the map')} style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt('Service area on the map')}</h2>
        <span className="mu sm">{tt('Draw where you work: clients in this area find you.')}</span>
        <label className="f">{tt("Area you serve")} <span className="mu xs">({tt('fills in from the map, you can edit it')})</span><span className="fieldwrap"><input className="inp" name="area" ref={areaRef} onInput={() => { areaAuto.current = false; }} maxLength={60} placeholder="Redwood City" defaultValue={I?.area ?? prefill?.area} /><ClearBtn /></span><FieldNote err={textErr.area} hidden={textNote.includes('area')} /></label>
        <ServiceAreaMap polygon={I?.polygon} lat={I?.baseLat} lng={I?.baseLng} radius={I?.radius ?? 15} onTown={onTown} draftKey={`nf_draft_${edit ? 'pro-edit' : 'pro-new'}_map`} saved={state?.saved ? state : undefined} />
        {trade === 'handyman' && <span className="mu xs">{tt(handyRule(Boolean(invite || I?.inCompany)))}</span>}
      </div>

      <div id="photo" className="card formcard" data-step={tt('Photo and page color')} data-filled={photo || figure ? 'yes' : 'no'} style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt("Photo and page color")}</h2>
        {I?.idChecked && <span className="mu xs">{tt(ID_FITS)}</span>}
        <FigureField name={name} initialFigure={I?.figure ?? null} initialPhoto={I?.photo ?? null} accent={accent} draftKey={`nf_draft_${edit ? 'pro-edit' : 'pro-new'}_photo`}
          saved={state?.saved ? state : undefined} onAccent={(c) => setFigAccent(c)} onChange={({ figure: f, photo: p }) => { setFigure(f); setPhoto(p); if (!f) setFigAccent(null); }} bindMirror={(fn) => { mirrorFig.current = fn; }} onPreview={() => openPreview()} />
        <label className="f">{tt("Work-clothes color")}<span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input type="color" name="uniform" value={uniform} onChange={(e) => { setUniform(e.target.value); setFigAccent(null); }} style={{ width: 52, height: 40, border: 0, background: 'none' }} />
          <span className="mu xs">{tt(figAccent ? 'Taken from your clothes in the photo. Pick another color if you like.' : figure && accent === '#B57A50' ? 'Dark clothes: your page uses NovaFides copper.' : 'Your page will use this color.')}</span></span></label>
        <span className="mu xs">{tt("Only a real photo of you. We may clean up the background and light, never your face or clothes.")}</span>
      </div>

      {!edit && <div className="card formcard" data-step={tt('Photos of your work')} style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt("Photos of your work")}</h2>
        <span className="mu sm">{tt("Add photos of jobs you have done, in any order: installs, repairs, before and after. Clients look at these first. You can add more later.")}</span>
        <PhotoPicker name="work_url" prefix="work" max={24} label={tt('Add work photos')} draftKey="nf_draft_pro-new_work" />
        <span className="mu xs">{tt("Only your own work. No faces of clients, house numbers or addresses in the photos.")}</span>
      </div>}

      {!edit && <div className="card formcard" data-step={tt('Your reviews on other sites')} style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt('Your reviews on other sites')} <span className="mu sm">· {tt('optional')}</span></h2>
        <span className="mu sm">{tt('Already have reviews on Yelp, Google or Thumbtack? Paste the links: clients see buttons to your profiles there, so you do not start from zero. We show only links, never copy ratings. You can add them later too.')}</span>
        <div className="row2">
          {EXT_SITES.map((x) => <label key={x.key} className="f">{x.name}<input className="inp" name={`ext_${x.key}`} type="url" maxLength={400} placeholder={x.hint} /></label>)}
        </div>
        <span className="mu xs">{tt('After you save, a NovaFides admin checks that the profiles are yours.')}</span>
      </div>}


      <div className="card formcard" id="services" data-step={tt('Services and your prices')} data-counts="input[name^=svc_], input[name=custom_name]" style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt("Services and your prices")}</h2>
        {!trade && <span className="mu sm">{tt('First choose your trade: its list of jobs shows up here.')} <a href="#trade">{tt('Choose your trade')} ↑</a></span>}
        {trade && trade !== 'other' && <span className="mu xs">{tt('Leave it empty and clients see “Price on request”. With a price you also appear in “Lowest price”.')} {tt('“Avg” is the usual Bay Area price: a hint for you, never shown as your price. “Recommended” is 5% under it, for new pros until they have reviews.')}</span>}
        {licWait && <div className="note xs lic-note wait">{waitSays('all')}</div>}
        {trade && !licensed && !licWait && <div className="note xs lic-note">🔒 {tt(trade === 'handyman' ? 'Jobs marked red need a CSLB license: your price is $1,000 or more (with materials), or the job needs a permit. Lower the price or choose only the other jobs.' : 'Jobs marked red need a CSLB license: your price is $1,000 or more (with materials), or the job needs a permit. Add your license number above, lower the price, or choose only the other jobs.')}</div>}
        {groups.map(([g, list]) => (
          // "Select all" sits beside the group heading, not inside it (a control inside the heading's tap area confuses screen readers)
          <div key={g} className="grp-wrap"><GroupAll name={groupName(list[0], lang)} />
          <details className="grp" open={I ? list.some((x) => x.id in I.services) : g === groups[0][0]}>
            <summary>{groupName(list[0], lang)} <span className="mu xs" style={{ whiteSpace: 'nowrap' }}>({list.length})</span></summary>
            {list.map((s) => { const odd = priceWrong(prices[s.id]), unit = priceUnit(s), per = unit ? ` ${tt(unit)}` : ''; return (
              <div key={s.id} className={`sv-row${odd ? ' odd' : ''}${!licensed && needsLic(s) ? (licWait ? ' wait' : ' lic') : ''}`} data-odd={odd ?? undefined}>
                {/* The whole name is the tap target, not just the 18px box (bots: too small on a phone). */}
                <label className="sv-pick"><input type="checkbox" name={`svc_${s.id}`} defaultChecked={Boolean(I && s.id in I.services)} aria-label={svcName(s, lang)} style={{ accentColor: 'var(--cu)', width: 18, height: 18 }} />
                <span>{svcName(s, lang)}<br /><small>{tt('Avg')} {usd(Math.round(marketMid(s)))}{per} · {tt('recommended')} {usd(roundPrice(marketMid(s) * 0.95))}{per}{s.permit ? ` · ${tt('permit')}` : ''}</small>
                  {licWait && needsLic(s) && <small className="wait-msg">{waitSays('one')}</small>}
                  {!licensed && !licWait && needsLic(s) && <small className="lic-msg">🔒 {tt(s.permit ? 'Needs a CSLB license: this job needs a permit' : (typedPrice(prices[s.id] ?? I?.services[s.id]) ?? 0) > 0 ? 'Needs a CSLB license: your price is $1,000 or more' : 'Needs a CSLB license: usually $1,000 or more')}</small>}
                  {odd && <small className="lic-msg" role="alert">⚠ {tt(odd)}</small>}</span></label>
                <input className="inp" name={`price_${s.id}`} inputMode="decimal" autoComplete="off" maxLength={10} aria-invalid={odd ? true : undefined} defaultValue={I?.services[s.id] ?? undefined} placeholder="$" onInput={(e) => { const v = e.currentTarget.value; setPrices((c) => ({ ...c, [s.id]: v })); }} aria-label={`${svcName(s, lang)} ${tt('price')}${per}`} />
              </div>); })}
          </details></div>
        ))}
        {trade && <CustomServices key={trade === 'other' ? 'own' : 'std'} grouped={trade === 'other'} initial={I?.custom ?? []} licensed={licensed || licWait} waiting={waitSays('one')} noLicense={trade === 'handyman'} draftKey={`nf_draft_${edit ? 'pro-edit' : 'pro-new'}_custom`} saved={state?.saved ? state : undefined} />}
      </div>

      <div className="card formcard" data-step={tt('Working hours')} style={{ scrollMarginTop: 150 }}>
        <h2 className="h3" style={{ margin: 0 }}>{tt("Working hours")}</h2>
        <span className="mu xs">{tt('Turn days on or off and set the hours for each day. Clients book only inside these hours.')}</span>
        <WeekHours initial={I?.hours ?? null} />
      </div>

      {!edit && <label className="agree"><input type="checkbox" name="agree" required />
        <span><Phrase text={tt(licensed || licWait ? 'I confirm I hold every license, permit and insurance my work requires, and I agree to the {terms} and the {privacy}. Prices, payment, contracts and warranty are between me and the client; NovaFides is not a party.'
          : trade === 'handyman' ? 'I confirm I take only jobs under $1,000 (with materials) that need no permit, I hold any insurance my work requires, and I agree to the {terms} and the {privacy}. Prices, payment, contracts and warranty are between me and the client; NovaFides is not a party.'
            : 'I confirm I take only jobs under $1,000 (with materials) that need no permit until I add a CSLB license, I hold any insurance my work requires, and I agree to the {terms} and the {privacy}. Prices, payment, contracts and warranty are between me and the client; NovaFides is not a party.')}
          parts={{ terms: <a href="/terms" target="_blank">{tt('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{tt('Privacy Policy')}</a> }} /></span></label>}
      <FormDraft form={formRef} id={edit ? 'pro-edit' : 'pro-new'} photo={I?.figure ?? I?.photo} area={area} done={state?.saved ? state : undefined} again={state?.error ? state : undefined} />
      {state?.error && <div className="err" role="alert">{tt(state.error, state.errorVars)}</div>}
      {state?.saved && <div className="okmsg" role="status">{tt("Saved. Your page is updated.")}</div>}
      {state?.saved && state.newer && <div className="note sm" role="status">{tt('Changed meanwhile in another tab or on another device: {list}. Those newer changes stay as they are, but this page still shows the older ones.', { list: state.newer.map((x) => tt(x)).join(', ') })} <button type="button" className="linkbtn" onClick={() => location.reload()}>{tt('Show what is saved now')}</button></div>}
      {state?.demo && <div className="note">{tt("Demo mode: the form checks out, but nothing was saved. Connect the database to accept real sign-ups.")}</div>}
      <div className="chips">
        <button type="button" className="btn ghost" onClick={openPreview}>👁 {tt('Preview my page')}</button>
        <span className={`submit-wrap${missing.length ? ' blocked' : ''}${tap ? ' tap' : ''}`} onClick={() => { if (!missing.length) return; setTap(true); setTimeout(() => setTap(false), 4000);
          formRef.current?.querySelectorAll('.sv-row.lic input[type=checkbox]:checked, .sv-row.odd input[type=checkbox]:checked').forEach((x) => x.closest('details')?.setAttribute('open', '')); /* the red jobs are in sight, not in a folded group */ }}>
          <button className="btn" disabled={pending || missing.length > 0} aria-describedby={missing.length ? 'pf-missing' : undefined}>{tt(pending ? 'Saving…' : edit ? 'Save changes' : 'Create my profile')}</button>
          {missing.length > 0 && <span className="submit-tip" id="pf-missing" role="tooltip"><b>{tt('Still needed:')}</b><ul>{missing.map((m) => <li key={m}>{tt(m)}</li>)}</ul></span>}
        </span>
      </div>
      {preview && <ProPreview d={preview} busy={flipBusy} onClose={() => setPreview(null)} onMirror={async () => {
        setFlipBusy(true);
        if (mirrorFig.current) await mirrorFig.current();
        setFlipBusy(false); setTimeout(() => showAgain.current(), 50);
      }} />}
      {!edit && <span className="mu xs">{tt(licWait ? 'Clients see your page right away, marked “New · not checked yet”, until we check your ID and your license with CSLB. We write to you and say how to show your ID. One person, one profile.' : 'Clients see your page right away, marked “New · not checked yet”, until we check your ID. We write to you and say how to show it. One person, one profile.')}</span>}
    </form>
  );
}
