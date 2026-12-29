'use client';
import Link from 'next/link';
import Disclaimer from '@/components/Disclaimer';
import GuestCode from '@/components/GuestCode';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBooking } from './actions';
import { addressArea, NO_TOWN, withState } from '@/lib/address-area';
import { askPlace, askSite } from '@/lib/ask-site';
import type { Made, Piece } from '@/lib/book-made';
import { useLang, useT } from '@/components/I18n';
import FormError from '@/components/FormError';
import { LEGAL_VERSION } from '@/lib/legal-short';
import { supabaseBrowser } from '@/lib/supabase/client';
import { sendForm } from '@/lib/keep-form';
import { usdShort } from '@/lib/money';
import { linkUsed, noAnswer, sendError, verifyError } from '@/lib/code-msg';
import { dropSent, keepCut, keepSent, keepTick, keptSent, sentJustNow, tooManyCodes, type SentCode } from '@/lib/code-kept';
import { keepFirstLang } from '@/lib/first-lang';
import { careful, LOST } from '@/lib/careful';
import type { Costs, Rise } from '@/lib/book-costs';
import { keepLater, madePage } from '@/lib/book-later';
import { bookKey, cameIn, dropForeign, keepInTab, newKey, onCameIn, picsKey, writer } from '@/lib/drafts';
import { moved, type Field } from '@/lib/fields';
import { nameError } from '@/lib/first-name';
import PageOf from '@/components/PageOf';
import Phrase from '@/components/Phrase';

// `price` of a job: only one the pro set themselves (page.tsx), else null.
type Summary = { mode: 'book' | 'estimate' | 'company'; to: string; /** the company of the technician: its office reads a visit too (an estimate request is a chat with the technician only) */ office?: string; /** "pro’s own price", as the orders name it */ own: string; svc?: string; t?: string; services: Record<string, { name: string; price: number | null; /** " per hour": the price is not the whole job's */ per?: string; /** the same as a key ("per hour", '' for the whole job): lib/book-costs */ unit?: string }>; slots: Record<string, string>; /** a company is asked for a day: each choice in the words of the order page ("This week" is the next seven days) */ days?: Record<string, string>; trip: string;
  /** the extra for an urgent visit: only for a visit of today (`slots`: today's times), as the database counts it */ urgent?: { fee: string; sum: number; slots: string[] };
  /** the visit fee and the smallest job of the pro as numbers: they go along with the request (lib/book-costs) */ costs?: { fee: number | null; least: number | null } };
const RISE: Record<Rise['k'], string> = { price: 'Price', fee: 'Visit fee', today: 'Urgent visit', least: 'Smallest job' };
export const OTHER = '__other';
/** A part of the form that is not asked now ("My job is not in the list" asks no time and no address yet): it keeps what was typed
 *  and picked for the way back, and sends nothing. */
const Part = ({ on, children }: { on: boolean; children: React.ReactNode }) => <fieldset className="bare" disabled={!on} hidden={!on}>{children}</fieldset>;
/** What a field holds, also in a part that is not asked now. */
const held = (f: HTMLFormElement, fd: FormData, k: string): string => {
  if (fd.has(k)) return String(fd.get(k) ?? '');
  const els = [...f.querySelectorAll<HTMLInputElement>(`fieldset:disabled [name="${k}"]`)]; return (els.find((x) => x.type !== 'radio' || x.checked)?.value) ?? '';
};

/**
 * Booking / estimate form with a live summary: who gets it, what, the pro's own price (or that it comes in the quote),
 * when, and what happens next.
 * "My job is not in the list": no calendar yet; the pro first answers with a price and how long it takes.
 * A guest stays on the page: name + email, a 6-digit code from the email, and the request is sent.
 * Missing answers are listed above the send button (in the page's language, not the browser's), each one a link to
 * its field, and the list shrinks as they are filled in.
 */
export default function BookForm({ hidden, children, when, where, whereOther, cta, ctaOther, summary, off = false, guest, askName, lastPhone, lastAddress, lastWords, keepsPhone, live }: {
  hidden: Record<string, string>; children: React.ReactNode; when?: React.ReactNode; where: React.ReactNode; whereOther?: React.ReactNode;
  cta: string; ctaOther?: string; summary: Summary; off?: boolean; guest?: boolean; askName?: boolean; /** the phone the signed-in client gave with their last visit, or the one of their account */ lastPhone?: string; /** the address filled in for "Book again" */ lastAddress?: string; /** the client's own words of the request before ("Pick another time") */ lastWords?: string; /** the account has a phone */ keepsPhone?: boolean; live?: boolean;
}) {
  // What was typed stays in this tab (below) until the request has really gone: only then is the draft forgotten.
  const draftKey = bookKey(hidden, Boolean(hidden.estimate), hidden.from);
  // The database keeps one booking per key, so the key stays with the draft: a press after a lost answer and a reload does not
  // send the request twice. A form without a draft takes a new one (not the page's: Back shows the page of a request that has gone).
  const key = useRef(hidden.key); const tried = useRef(false), done = useRef(false); const router = useRouter();
  const forget = () => { done.current = true; try { sessionStorage.removeItem(draftKey); sessionStorage.removeItem(picsKey(draftKey)); } catch { /* storage off */ } };
  const t = useT(); const lang = useLang();
  // A request that had arrived already, and does not hold what the form says now: that is kept for its page (lib/book-later).
  const later = (order: string, get: (k: string) => string, photos: string[], lost = false) => keepLater(order, owner.current, get('svc') === OTHER ? t('Not in the list: described by you') : summary.services[get('svc')]?.name ?? t('Described by you'), get, photos, lost);
  const [state, action, pending] = useActionState(careful(createBooking, (to, f) => {
    const id = /^\/orders\/([0-9a-f-]{36})\?sent=was/.exec(to)?.[1]; if (id) later(id, (k) => String(f.get(k) ?? ''), f.getAll('photo_url').map(String));
    forget();
  }), undefined);
  // The client's own open request for the same job was named here: the next press sends one more on purpose.
  const [more, setMore] = useState(''); useEffect(() => { if (state?.twice) setMore(state.twice); }, [state]);
  const asked = useRef(''); // the job of the last press: with another one now, what was said then is not about it
  const ref = useRef<HTMLFormElement>(null);
  const [v, setV] = useState<Record<string, string>>({});
  // read: the form was read at least once; from then on a time that is not ticked is no time (a day switched without
  // picking a new time showed the link's old time in the summary).
  const [readOnce, setReadOnce] = useState(false);
  const read = () => { if (!ref.current) return; const f = new FormData(ref.current);
    setV(Object.fromEntries([...f.entries()].filter(([, x]) => typeof x === 'string')) as Record<string, string>); setReadOnce(true);
    if (errs.length) mark(check()); };
  const other = (v.svc ?? summary.svc) === OTHER && summary.mode === 'book';
  const mode = other ? 'estimate' : summary.mode;
  const svc = summary.services[v.svc ?? summary.svc ?? ''];
  const where2 = mode === 'estimate' ? [v.city, v.zip].filter(Boolean).join(' ') : v.address;
  const whenTxt = mode === 'book' ? summary.slots[(readOnce ? v.t : summary.t) ?? ''] : mode === 'company' ? summary.days?.[v.day ?? ''] : null;
  // What is odd about the place of an estimate request (the ZIP of another town, outside the Bay Area) is said at once, as on /ask.
  const [odd, setOdd] = useState<string | null>(null); const looked = useRef(0);
  const city = mode === 'estimate' ? v.city ?? '' : '', zip = mode === 'estimate' ? (v.zip ?? '').trim() : '';
  useEffect(() => { const n = ++looked.current;
    if ((!city && !zip) || (zip && zip.length < 5)) { setOdd(null); return; }
    void askPlace(city, zip).then((s) => { if (n === looked.current && s !== undefined) setOdd(s); });
  }, [city, zip]);
  const next = other ? 'The pro looks at your description and photos, then answers with a price and about how long the job takes. After that you pick a time.'
    : mode === 'book' ? 'This is a visit request. The pro confirms the time and you get a notification. Agree on the final price in a quote before work starts.'
    : mode === 'estimate' ? 'Your request, area and photos go to the pro in a chat. The pro answers there or sends a quote you can accept.'
    : 'The office picks a technician and you see who is coming in your orders. Agree on the final price in a quote before work starts.';

  // Guest: confirm the email with a code right here, then send the same form.
  const [signed, setSigned] = useState(!guest);
  const [step, setStep] = useState<'form' | 'code'>('form'); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null); const [sentAt, setSentAt] = useState(0); const [sends, setSends] = useState(0);
  const [codeTo, setCodeTo] = useState(''); // the email the code went to
  const [many, setMany] = useState(false); // too many codes were asked for: the last one can still be typed
  const lock = useRef(false), cut = useRef(''); // one send or check at a time, also between fast taps; the code whose answer did not come
  const [going, setGoing] = useState(false); // from the press to its answer, also while the photos go up: nothing in the form changes
  useEffect(() => { if (!pending) { lock.current = false; setGoing(false); } }, [pending]);
  const [look, setLook] = useState(false), unsure = useRef(false); // looking whether the last send has made its order (below); the site could not say it yet
  const [came, setCame] = useState<{ id: string; off: boolean; press: boolean } | null>(null); // that order, when it is done or days old: the form starts anew and says so
  useEffect(() => { if (!came?.press) return; const n = ref.current?.querySelector<HTMLElement>('.came'); n?.scrollIntoView({ block: 'center', behavior: 'smooth' }); n?.focus({ preventScroll: true }); }, [came]); // (before anything new goes out)
  // The step of the code, as it is after a send. Kept in this tab beside the draft: the person goes to the mail program for the
  // code, and the phone may load the page again (the same on the other forms: components/GuestGate.tsx).
  const toCode = (x: Omit<SentCode, 'place'>) => { keepSent({ ...x, place: draftKey }); setCodeTo(x.email); setSends(x.n); setSentAt(x.at); setMany(false); setStep('code'); };
  const flush = async () => { const f = ref.current as (HTMLFormElement & { nfFlush?: () => Promise<void> }) | null; if (f?.nfFlush) await f.nfFlush(); };
  // Photos go up before the form is sent (an upload on its way, or photos waiting in the browser); if they fail, the form
  // waits with a message instead of going without them.
  const flushOk = async () => {
    try { await flush(); return true; } catch { setMsg(t('The photos did not upload. Check the connection and press Send again, or remove the photos and send without them.')); return false; }
  };
  // What was typed stays in this tab (a reload, or a look at the email for the code, keeps it), never the tick. The photos are
  // kept beside it by their own component (PhotoPicker, `tabKey`). The chosen time comes back too while it is still open.
  // `qa`: the answers to the quick questions; they are buttons, so their own component puts them back (components/SvcQuestions.tsx).
  const KEEP = ['svc', 'qa', 'notes', 'address', 'city', 'zip', 'day', 'g_name', 'g_email', 'phone', 'my_name', 't'];
  // The job the page link chose is kept with the draft: a draft made under another link (an older visit to this pro)
  // does not change the job a new link (a photo, a service) chose; under the same link, what the client picked comes back.
  const linkSvc = () => ref.current?.querySelector<HTMLSelectElement>('select[name="svc"]')?.dataset.link ?? '';
  // What the page filled in by itself: the city and ZIP of its link (from the search: data-base holds them), the address of
  // "Book again", the last phone, the words of the request before. A draft made over the same words brings back what the client wrote there, also a corrected
  // or emptied field; a new link's city and ZIP win.
  const PREFILL = ['day', 'city', 'zip', 'address', 'phone', ...(lastWords ? ['notes'] : [])];
  const prefilled = (k: string) => (k === 'address' ? lastAddress : k === 'phone' ? lastPhone : k === 'notes' ? lastWords : ref.current?.querySelector<HTMLElement>(`[name="${k}"][data-base]`)?.dataset.base) ?? '';
  // The time the page link chose (the calendar's data-base): the same rule for the time the client ticked instead.
  const linkTime = () => ref.current?.querySelector<HTMLElement>('.daypick[data-base]')?.dataset.base;
  // An empty job choice is kept too (a client who cleared the link's job on purpose does not get it back on reload),
  // and so are the emptied fields the page had filled in.
  // `_sent`: this very request went out under its key, and no answer came. `_uid`: whose page this is (lib/drafts).
  // `_went`, `_came`: these words went along into an estimate request, or came along into this one (components/CarryDraft): kept as they were.
  const owner = useRef(''), late = useRef(''), along = useRef<Record<string, string>>({});
  const typedNow = (f: HTMLFormElement): Record<string, string> => { const fd = new FormData(f); return Object.fromEntries(KEEP.map((k) => [k, held(f, fd, k) || (k === 't' ? late.current : '')])); };
  const saveDraft = () => { const f = ref.current; if (!f || done.current) return; const there = (k: string) => Boolean(f.querySelector(`[name="${k}"]`));
    const kept = Object.fromEntries(Object.entries(typedNow(f)).filter(([k, x]) => x || (['svc', 'qa', ...PREFILL].includes(k) && there(k))));
    try { keepInTab(draftKey, JSON.stringify({ ...kept, _uid: owner.current,
      _link: linkSvc(), _key: key.current, ...along.current, ...(tried.current ? { _sent: '1' } : {}), ...Object.fromEntries(PREFILL.filter(there).map((k) => [`_base_${k}`, prefilled(k)])),
      ...(linkTime() !== undefined ? { _base_t: linkTime() } : {}) })); } catch { /* storage off */ } };
  useEffect(() => onCameIn((uid) => { owner.current = uid; saveDraft(); }), []); // eslint-disable-line react-hooks/exhaustive-deps -- a guest who confirmed a code here
  // The time: its day is opened first, then the time is ticked if the calendar still offers it. While the calendar is not asked
  // for ("My job is not in the list"), the time waits (`late`) until it is.
  const pickTime = (f: HTMLFormElement, x: string) => {
    if (f.querySelector('fieldset:disabled .daypick')) { late.current = x; return; }
    const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
    const radio = (iso: string) => [...f.querySelectorAll<HTMLInputElement>('input[name="t"][type="radio"]')].find((r) => r.value === iso);
    const btn = f.querySelector<HTMLButtonElement>(`.daypick .day[data-day="${dayOf(x)}"]:not([disabled])`);
    const link = f.querySelector<HTMLInputElement>('input[name="t"]:checked')?.value;
    if (btn) { btn.click(); setTimeout(() => {
      const r = radio(x); if (r) { r.click(); return; }
      // that time was taken meanwhile: the link's time stays chosen (its day opens again)
      if (link) { f.querySelector<HTMLButtonElement>(`.daypick .day[data-day="${dayOf(link)}"]`)?.click(); setTimeout(() => radio(link)?.click(), 0); }
    }, 0); }
  };
  // Another kind of request asks other fields: they are read again, for the summary (they were switched off when the job was chosen).
  const asks = useRef(other);
  useEffect(() => { if (asks.current === other) return; asks.current = other; read();
    const x = late.current; if (other || !x || !ref.current) return; late.current = ''; pickTime(ref.current, x);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [other]);
  // A send of this form was tried, and maybe only its answer was lost: then the order it made opens (its time is taken now, so the
  // client would pick another one and wonder). For some seconds at most nothing is sent and nothing in the form changes: what is
  // compared is what is kept. No answer to this either: the next press asks again, and then goes under the same key, by which the
  // site finds the order. True: the order was found, this press sends nothing.
  // `d`: what the form said; `here`: the request of this link; `left`: the page was left meanwhile, an answer that comes then does
  // nothing; `press`: the button asks (photos that wait here go up first).
  const findSent = async (f: HTMLFormElement, d: Record<string, string>, here: boolean, left: () => boolean, press = false): Promise<boolean> => {
    lock.current = true; setLook(true); setMsg(null); const free = () => { lock.current = false; setLook(false); };
    if (press && !(await flushOk())) { free(); return true; }
    const urls = () => new FormData(f).getAll('photo_url').map(String);
    let shots: string[] | null = null; // the photos the form holds (null: not known, some wait here still or did not come back)
    if (press) shots = f.querySelector('[data-lost]') ? null : urls();
    else try { const x = JSON.parse(sessionStorage.getItem(picsKey(draftKey)) ?? 'null') as { urls?: string[]; pics?: string[]; lost?: boolean } | null; shots = !x ? [] : x.lost || x.pics?.length ? null : x.urls ?? []; } catch { /* storage off */ }
    const r = await askSite<{ made: Made | null }>('/api/order-of', { key: d._key, photos: shots, form: Object.fromEntries(KEEP.map((k) => [k, d[k] ?? ''])) }); if (left()) return true;
    const o = r?.made;
    if (o && here && o.state === 'here') {
      // Photos that wait here still go along. When they cannot go up, the form keeps them and says so: the next press asks once more.
      if (!press) { const up = await flushOk(); if (left()) return true; if (!up) { unsure.current = true; free(); return true; } }
      if (o.not.length) later(o.id, (k) => d[k] ?? '', urls(), Boolean(f.querySelector('[data-lost]')));
      forget(); router.replace(madePage(o)); return true;
    }
    // The order was called off, is done or days old, or was for another job: what is written here now is a new request. The words,
    // the answers and the photos that order holds have gone with it (only after it was called off they stay for the next one);
    // what it does not hold is new, and stays.
    if (o && here) { key.current = newKey(); tried.current = false; }
    if (o && (!here || o.state !== 'off')) {
      const box = f.querySelector<HTMLTextAreaElement>('textarea[name="notes"]'), has = (p: Piece) => !o.not.includes(p);
      if (has('words') && box && d.notes && box.value === d.notes) { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, ''); box.dispatchEvent(new Event('input', { bubbles: true })); }
      if (has('words')) f.dispatchEvent(new CustomEvent('nf-answers', { detail: null }));
      if (has('photos')) f.dispatchEvent(new CustomEvent('reset', { detail: 'came' }));
    }
    if (o) { read(); saveDraft(); setCame({ id: o.id, off: o.state === 'off', press }); }
    if (here) { unsure.current = !r; if (!r) setMsg(t(LOST)); }
    free(); return Boolean(o);
  };
  // Restoring the draft takes two steps: the job first (it can switch the form: the choice of a job not in the list shows
  // city and ZIP instead of the address), then, once the form shows the right fields, everything else.
  const draft = useRef<Record<string, string> | null>(null); const [restore, setRestore] = useState(0);
  const early = useRef(new Set<string>()); // typed or chosen before the page's script was there (or put back by the browser): that stays
  useEffect(() => {
    const f = ref.current; if (!f) return; let left = false;
    owner.current = writer(); dropForeign(draftKey); // (what another account wrote here is forgotten)
    if (!restore) early.current = new Set([...f.querySelectorAll<Field>('input[name], textarea[name], select[name]')].filter(moved).map((x) => x.name));
    let d: Record<string, string> = {}; try { d = JSON.parse(sessionStorage.getItem(draftKey) ?? '{}'); } catch { /* none */ }
    if (!d || typeof d !== 'object') d = {}; along.current = Object.fromEntries(['_went', '_came'].filter((k) => typeof d[k] === 'string' && d[k]).map((k) => [k, d[k]]));
    // The same request goes on under its key; the job of another link is another request.
    const here = (d._link ?? '') === linkSvc(), old = here ? d._key : undefined; key.current = old || newKey(); tried.current = Boolean(old && d._sent);
    // (typed before the script was there: it is what the form says now, and an order that does not hold it keeps it for its page)
    const now = early.current.size ? typedNow(f) : {}; if (d._key && d._sent) void findSent(f, { ...d, ...Object.fromEntries(KEEP.filter((k) => early.current.has(k)).map((k) => [k, now[k] ?? ''])) }, here, () => left);
    const el = f.querySelector<HTMLSelectElement>('select[name="svc"]');
    // a new link's job wins over an older draft
    if (el && !early.current.has('svc') && typeof d.svc === 'string' && (d._link ?? '') === linkSvc() && [...el.options].some((o) => o.value === d.svc) && el.value !== d.svc) {
      el.value = d.svc; el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    draft.current = d; setRestore(1);
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const f = ref.current; const d = draft.current; if (!restore || !f || !d) return;
    draft.current = null;
    // (emptied on purpose under this link: null, also over the answers of the request before)
    if (typeof d.qa === 'string' && (d.qa || (d._link ?? '') === linkSvc())) f.dispatchEvent(new CustomEvent('nf-answers', { detail: d.qa || null }));
    for (const [k, x] of Object.entries(d)) {
      if (!KEEP.includes(k) || k === 'svc' || k === 'qa' || typeof x !== 'string' || early.current.has(k)) continue;
      // A time a new page link chose wins, also when it was taken meanwhile (then nothing is ticked and the client picks
      // again: an older draft's time is not slipped in); under the same link, the time the client ticked comes back.
      if (k === 't') {
        const base = linkTime() ?? '';
        const mine = typeof d._base_t === 'string' && d._base_t === base;
        if ((base || f.querySelector('input[name="t"]:checked')) && !mine) continue;
        if (!Number.isNaN(Date.parse(x))) pickTime(f, x);
        continue;
      }
      // filled in by the page with the same words as then: the draft wins, also when it is empty (a draft from before this
      // rule, or from another link, fills only an empty field, as below)
      const mine = PREFILL.includes(k) && typeof d[`_base_${k}`] === 'string' && d[`_base_${k}`] === prefilled(k);
      // A new preferred day in a company link wins over the old draft. A correction under this same link still survives reload.
      if (k === 'day' && prefilled(k) && !mine) continue;
      const els = [...f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[name="${k}"]`)];
      for (const el of els) {
        if (el instanceof HTMLInputElement && el.type === 'radio') { if (el.value === x && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); } continue; }
        if (el instanceof HTMLSelectElement) {
          if ((mine || !el.value || !PREFILL.includes(k)) && [...el.options].some((o) => o.value === x) && el.value !== x) { el.value = x; el.dispatchEvent(new Event('change', { bubbles: true })); }
          continue;
        }
        if (el.value === x) continue;
        // something already there (from the page link) wins; an address or a phone the page filled in gives way to what the
        // client typed, not to what an older link had filled in
        if (el.value && !mine && (!el.dataset.prefill || !x || x === d[`_base_${k}`])) continue;
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, x);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    const sent = guest && live ? keptSent(draftKey) : null; // the box "I agree" was ticked before that code was sent, and may have been unticked since
    if (sent) { const tick = f.querySelector<HTMLInputElement>('input[name="g_agree"]'); if (tick) tick.checked = !sent.off; toCode(sent); }
    read();
    // The address field shows what was put into it only after this: the summary and the draft are written once more then
    // (the draft had kept the address of before, and a second reload brought that one back).
    if (Object.keys(d).length) setTimeout(() => { read(); saveDraft(); }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restore]);
  const agreed = Boolean(v.g_agree); useEffect(() => { if (step === 'code') keepTick(draftKey, agreed); }, [agreed, step, sentAt, draftKey]);
  // A refusal from the server (the time was just taken, …) or a lost connection keeps the draft. After a refusal nothing has gone
  // out with that press; when no answer came, nobody knows. `off`: the request of before was called off, the next press sends a new one.
  const before = useRef(false);
  useEffect(() => { if (state?.off) { key.current = newKey(); tried.current = false; } else if (state && state.error !== LOST) tried.current = before.current; if (state) saveDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const told = useRef(false);
  const send = async (form: HTMLFormElement) => {
    if (lock.current) return;
    // Photos that did not come back after a reload are said here too, once: the request does not go without them in silence, and
    // never by itself (the guest's code step ends in this send).
    if (!told.current && form.querySelector('[data-lost]')) { told.current = true; setMsg(t('Not sent yet: there were photos here that did not come back with the page. Add them again, or press the button once more to send without them.')); return; }
    lock.current = true; setMsg(null); setGoing(true);
    if (!(await flushOk())) { lock.current = false; setGoing(false); return; }
    // The first press takes a key of its own: a tab somebody copied holds the same draft, and its request is another one.
    if (!tried.current) key.current = newKey();
    const fd = new FormData(form); fd.set('key', key.current); before.current = tried.current; tried.current = true; asked.current = String(fd.get('svc') ?? ''); saveDraft();
    startTransition(() => action(fd));
  };

  // What is still missing, with the field to go to (checked here, so a guest gets no code email for a half-filled form).
  type Miss = { msg: string; sel: string };
  const [errs, setErrs] = useState<Miss[]>([]);
  const missRef = useRef<HTMLDivElement>(null); const [tries, setTries] = useState(0);
  useEffect(() => { if (!tries) return; const m = missRef.current; m?.scrollIntoView({ block: 'center', behavior: 'smooth' }); m?.focus({ preventScroll: true }); }, [tries]);
  const check = (): Miss[] => {
    const f = ref.current; if (!f) return [];
    const fd = new FormData(f); const s = (k: string) => String(fd.get(k) ?? '').trim(); const has = (q: string) => Boolean(f.querySelector(q));
    const out: Miss[] = [];
    // every request says what the job is: one from the list, or a few words (a pro with no list shows only the box for words)
    if (!other && !s('svc') && s('notes').length < 5) out.push(has('select[name="svc"]') ? { msg: 'Describe the job in a few words or choose a service.', sel: 'select[name="svc"]' }
      : { msg: 'Describe the job in a few words: what needs to be done and where.', sel: 'textarea[name="notes"]' });
    // the job of before left the pro's list with the last press: another one is chosen, so no request goes out without the job by a second tap
    // (an estimate request has no such choice: there the words alone say what it is)
    else if (summary.mode === 'book' && !other && !s('svc') && state?.gone && has('select[name="svc"]')) out.push({ msg: 'Choose another job from the list, or “My job is not in the list: I will describe it”.', sel: 'select[name="svc"]' });
    if (other && s('notes').length < 10) out.push({ msg: 'Describe the job in a few words: what needs to be done and where.', sel: 'textarea[name="notes"]' });
    if (mode === 'company' && has('input[name="day"]') && !s('day')) out.push({ msg: 'Choose a day.', sel: 'input[name="day"]' });
    if (mode === 'book' && has('.daypick') && !s('t')) out.push({ msg: 'Please pick a time.', sel: '.daypick .day[aria-pressed="true"], .daypick .day:not([disabled])' });
    if (mode === 'estimate' && has('select[name="city"]') && !s('city') && !s('zip')) out.push({ msg: 'Choose your city or enter a ZIP code.', sel: 'select[name="city"]' });
    if (mode !== 'estimate' && has('input[name="address"]') && s('address').length < 5) out.push({ msg: 'Please enter the job address.', sel: 'input[name="address"]' });
    if (mode !== 'estimate' && s('phone') && s('phone').replace(/\D/g, '').length < 10) out.push({ msg: 'Write the phone with its area code, or leave it empty.', sel: 'input[name="phone"]' });
    const name = askName && !guest && has('input[name="my_name"]') ? 'my_name' : guest && !signed ? 'g_name' : '', wrong = name && nameError(s(name));
    if (wrong) out.push({ msg: wrong, sel: `input[name="${name}"]` });
    if (guest && !signed) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s('g_email'))) out.push({ msg: 'Please enter your email: we send the code to it.', sel: 'input[name="g_email"]' });
      if (!s('g_agree')) out.push({ msg: 'Please agree to the Terms of Use and Privacy Policy.', sel: 'input[name="g_agree"]' });
    }
    return out;
  };
  // Shows the list and marks the fields (a day button is pointed at, not marked).
  const mark = (list: Miss[]) => {
    const f = ref.current; setErrs(list);
    f?.querySelectorAll('[aria-invalid="true"]').forEach((x) => x.removeAttribute('aria-invalid'));
    for (const m of list) { const el = f?.querySelector(m.sel); if (el && el.tagName !== 'BUTTON') el.setAttribute('aria-invalid', 'true'); }
  };
  // Until the yes the pro sees only the town and the ZIP of the address. One that names neither is said before a guest gets a code for it,
  // with the way to the field (the site asks the same at the end: app/book/actions.ts). No answer in 4 seconds: then the site says it.
  const noTown = async (f: HTMLFormElement) => {
    const a = withState(String(new FormData(f).get('address') ?? '').trim()); if (!live || mode === 'estimate' || !a) return false;
    lock.current = true; setBusy(true);
    const area = await Promise.race([addressArea(supabaseBrowser(), a), new Promise<string>((ok) => { setTimeout(() => ok(a), 4000); })]).catch(() => a);
    lock.current = false; setBusy(false); return area === null;
  };
  const goTo = (sel: string) => { const el = ref.current?.querySelector<HTMLElement>(sel); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.focus({ preventScroll: true }); };

  const sendCode = async (again: boolean) => {
    if (lock.current) return;
    const email = again ? codeTo : (v.g_email ?? '').trim();
    lock.current = true; setBusy(true); setMsg(null); setInfo(null); setMany(false);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email, options: { data: { full_name: v.g_name, terms_version: LEGAL_VERSION } } });
    lock.current = false; setBusy(false);
    // Asked again within a minute, the mail server sends nothing, but the code on its way works: its field opens as after a send.
    const before = error && !again ? sentJustNow(error.message) : null;
    if (error && before === null) { setMany(!again && tooManyCodes(error.message)); setMsg(sendError(error, t)); return; }
    toCode({ email, name: v.g_name, at: before ?? Date.now(), n: Math.max(1, sends + (error ? 0 : 1)) });
    if (again) setInfo(t('We sent a new code. Use the code from the newest email: the old one no longer works.'));
  };
  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget; e.preventDefault();
    // (asked before the list of what is missing: the time chosen then is taken by that very request)
    if (lock.current) return;
    if (unsure.current && await findSent(form, { ...typedNow(form), _key: key.current ?? '' }, true, () => false, true)) return;
    const missing = check(); mark(missing);
    if (missing.length) { setMsg(null); setTries((n) => n + 1); return; }
    if (await noTown(form)) { setMsg(null); mark([{ msg: NO_TOWN, sel: 'input[name="address"]' }]); setTries((n) => n + 1); return; }
    if (signed || !live) { await send(form); return; }
    await sendCode(false);
  };
  const verify = async (code: string) => {
    if (lock.current) return;
    // What is missing is said before the code is used up, and the box "I agree" can be unticked while it is on its way. (The email stays as it was.)
    const missing = check().filter((m) => !m.sel.includes('g_email')); mark(missing);
    if (missing.length) { setMsg(null); setInfo(null); setTries((n) => n + 1); return; }
    lock.current = true; setBusy(true); setMsg(null); setInfo(null);
    const sb = supabaseBrowser(), out = keepCut(draftKey, code), before = out.again || cut.current === code;
    const { data, error } = await sb.auth.verifyOtp({ email: codeTo, token: code, type: 'email' }), user = error ? await linkUsed(sb, codeTo) : data.user;
    if (error && !user) { lock.current = false; setBusy(false); setMsg(verifyError(error, sentAt, sends, t, before)); if (noAnswer(error)) cut.current = code; else out.undo(); return; }
    dropSent(); if (user) cameIn(user.id); // the form, its draft and its photos are this account's from now on
    await sb.rpc('accept_terms', { v: LEGAL_VERSION });
    await keepFirstLang(sb, user, lang);
    lock.current = false; setSigned(true); setStep('form'); setBusy(false);
    // Signed in now: the same form is sent (its photos go up first; if they fail, the form waits with a message).
    setTimeout(() => sendForm(ref.current), 120);
  };

  // The phone goes with a visit: the pro (or the company) reads it once the visit is confirmed. An estimate request is a
  // chat, where a number cannot be hidden later: there the client gives it when they want to.
  const phoneField = summary.mode !== 'estimate' && <label className="f">{t('Phone (optional, hidden until the visit is confirmed)')}
    <input className="inp" name="phone" type="tel" inputMode="tel" maxLength={30} autoComplete="tel" placeholder="(650) 555-0123" defaultValue={lastPhone} data-prefill={lastPhone ? '1' : undefined} /></label>;
  // The extra for an urgent visit: for a time of today, and before a time is chosen while today has open ones.
  const at = (readOnce ? v.t : summary.t) ?? '';
  const urgent = mode === 'book' && summary.urgent && (at ? summary.urgent.slots.includes(at) : summary.urgent.slots.length > 0) ? summary.urgent.fee : null;
  // What this page names as the cost right now: when the pro has raised it since, the site says so before anything is sent.
  const costs: Costs | null = mode === 'book' && summary.costs ? { job: v.svc ?? summary.svc ?? '', t: at, price: svc?.price ?? null, per: svc?.unit ?? '', ...summary.costs, today: at && urgent ? summary.urgent!.sum : null } : null;
  const money = (n: number | null, k: Rise['k']) => (n == null ? t(k === 'price' ? 'comes in the quote' : k === 'today' ? 'none' : 'not set') : `${k === 'today' ? '+' : ''}${usdShort(n)}`);
  /** What a price is for ("per hour"), when the old and the new one are not both for the whole job. */
  const forWhat = (n: number | null, i: 0 | 1, per: Rise['per']) => (n == null || !per ? '' : ` ${t(per[i] || 'for the whole job')}`);
  const sameJob = asked.current === (v.svc ?? summary.svc ?? ''), dear = sameJob && state?.dearer, twice = sameJob && state?.twice, office = state?.office;

  // Back to this very link: under it the draft in this tab brings back everything the client chose and typed.
  const signIn = <a className="nobr" href={`/login?next=${encodeURIComponent(`/book?${new URLSearchParams({ ...Object.fromEntries(Object.entries(hidden).filter(([k]) => k !== 'key' && k !== 'office')), ...(summary.svc ? { svc: summary.svc } : {}), ...(summary.t ? { t: summary.t } : {}) })}`)}`}
    onClick={(e) => { saveDraft(); e.currentTarget.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; }}>{t('Already have an account? Sign in')} →</a>;

  return (
    <form ref={ref} action={action} className="list" onChange={() => { read(); saveDraft(); }} onInput={() => { read(); saveDraft(); }} onSubmit={onSubmit} noValidate data-flush>
      {look && <div className="again wait" role="status">{t('Checking whether your last request has arrived…')}</div>}
      {came && <div className="note came" role="status" tabIndex={-1}>{came.off ? t('The request you sent from this page before was declined or cancelled. What you send now is a new request.') : `✓ ${t('The request you sent from this page before has arrived. What you write here now is a new request.')}`} <Link href={`/orders/${came.id}`}>{t('Open that request')} →</Link></div>}
      {Object.entries(hidden).map(([k, x]) => k !== 'as' && <input key={k} type="hidden" name={k} value={x} />)}
      <PageOf uid={hidden.as} />
      {costs && <input type="hidden" name="costs" value={JSON.stringify(costs)} />}
      {more && <input type="hidden" name="more" value={more} />}
      {/* nothing is changed from the press on (inert: the photos go up first, and fields that are switched off would not be read) */}
      <fieldset className="bare" disabled={pending} inert={going || look}>
      {children}
      {other
        ? <div className="card step other-note"><b>🔎 {t('The pro looks at your job first')}</b>
            <span className="sm">{t('Describe the job above and add photos. The pro answers with a price and about how long it takes. Only then you see the calendar and pick a time.')}</span>
            <input type="hidden" name="estimate" value="1" /></div>
        : null}
      {when && <Part on={!other}>{when}</Part>}
      <Part on={!other}>{where}</Part>
      {whereOther && summary.mode === 'book' && <Part on={other}>{whereOther}</Part>}
      {odd && <p className="note sm" role="status" style={{ margin: 0 }}>{odd}</p>}

      {!guest && (askName || phoneField) && <Part on={askName || mode !== 'estimate'}><div className="card step">
        <h2><i>✉</i>{t(askName ? 'How to reach you' : 'Your phone')}</h2>
        {askName && <label className="f">{t('Your name for the pro')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} /></label>}
        <Part on={mode !== 'estimate'}>{phoneField}
          {phoneField && lastPhone && (!readOnce || v.phone === lastPhone) && <span className="mu xs">{t(keepsPhone ? 'Your phone is filled in. You can give another one for this visit.' : 'The phone from your last visit is filled in. Clear it to send none.')}</span>}</Part>
      </div></Part>}
      {guest && <div className="card step guest-step" hidden={signed}>
        <h2><i>✉</i>{t('How to reach you')}</h2>
        <span className="mu sm">{t('No password: we email you a 6-digit code, and you type it here.')} {signIn}</span>
        <div className="row2">
          <label className="f">{t('Your name')}<input className="inp" name="g_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={t('First and last name')} /></label>
          <label className="f">{t('Email')}<input className="inp" name="g_email" type="email" required autoComplete="email" placeholder="you@example.com" readOnly={step === 'code'} /></label>
        </div>
        <Part on={mode !== 'estimate'}>{phoneField}</Part>
        <label className="agree"><input type="checkbox" name="g_agree" value="1" />
          <span><Phrase text={t('I am 18 or older and agree to the {terms} and the {privacy}.')} parts={{ terms: <a href="/terms" target="_blank">{t('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{t('Privacy Policy')}</a> }} /></span></label>
      </div>}
      </fieldset>

      <div className="card summary">
        <b>{t('Check your request')}</b>
        <dl>
          <dt>{t('Goes only to')}</dt><dd>{summary.to}{mode === 'book' && summary.office ? ` · ${summary.office}` : ''}</dd>
          <dt>{t('Job')}</dt><dd>{other ? t('Not in the list: described by you') : svc?.name ?? ((v.notes ?? '').trim().length >= 5 ? t('Described by you') : <span className="mu">{t('Not filled in yet')}</span>)}</dd>
          <dt>{t('Price')}</dt><dd>{svc?.price != null ? <>{usdShort(svc.price)}{svc.per} <span className="mu xs">{summary.own}</span></>
            : <span className="mu">{t(other ? 'The pro answers with a price' : 'Agreed in a quote before work starts')}</span>}</dd>
          <dt>{t('Visit fee')}</dt><dd>{summary.trip}</dd>
          {urgent && <><dt>{t('Urgent visit')}</dt><dd>{urgent} <span className="mu xs">{t('for a visit today')}</span></dd></>}
          {other ? <><dt>{t('When')}</dt><dd><span className="mu">{t('After the pro answers')}</span></dd></>
            : whenTxt && <><dt>{t('When')}</dt><dd><b>{whenTxt}</b></dd></>}
          {where2 && <><dt>{t('Where')}</dt><dd>{where2}</dd></>}
        </dl>
        <span className="mu xs">{t(next)}</span>
        <Disclaimer />
      </div>
      {errs.length > 0 && <div className="err miss" role="alert" tabIndex={-1} ref={missRef}>
        <b>{t('Before sending, please fill in:')}</b>
        <ul>{errs.map((m) => <li key={m.msg + m.sel}><a href="#" onClick={(e) => { e.preventDefault(); goTo(m.sel); }}>{t(m.msg)}</a></li>)}</ul>
      </div>}
      <FormError error={state?.error} className="err" />
      {state?.off && !pending && <div className="note" role="alert">{t('The request you sent from this page before was declined or cancelled. What you send now is a new request.')} <Link href={`/orders/${state.off}`}>{t('Open that request')} →</Link></div>}
      {!pending && (office !== undefined || dear || twice) && <div className="note" role="alert">
        {office !== undefined && <><b>{office ? t('Not sent yet: {name} works for {company} now, so its office will read this request too.', { name: summary.to, company: office })
          : t('Not sent yet: {name} does not work for a company any more, so this request goes to {name} alone.', { name: summary.to })}</b><br /></>}
        {dear && <><b>{t('Not sent yet: the price has changed since you opened this page.')}</b>
          <ul style={{ margin: '4px 0', paddingLeft: 18 }}>{dear.map((x) => <li key={x.k}>{t(RISE[x.k])}: {money(x.was, x.k)}{forWhat(x.was, 0, x.per)} → <b className="num">{money(x.now, x.k)}{forWhat(x.now, 1, x.per)}</b></li>)}</ul></>}
        {twice && <><b>{t(dear || office !== undefined ? 'You already have an open request to {name} for this job.' : 'Not sent yet: you already have an open request to {name} for this job.', { name: summary.to })}</b> <Link href={`/orders/${twice}`}>{t('Open that request')} →</Link><br /></>}
        {t(dear || office !== undefined ? 'If this suits you, press the button again.' : 'If you want one more visit, press the button again.')}</div>}
      {!pending && state?.yours && <div className="err" role="alert">{t('Not sent: at that time you already have a visit with {name}. Open it, or pick another time here.', { name: summary.to })} <Link href={`/orders/${state.yours}`}>{t('Open order')} →</Link></div>}
      {msg && step !== 'code' && <div className="err" role="alert">{msg}</div>}
      {state?.demo && <div className="note">{t('Demo mode: the request was not sent. When the database is connected, this creates a real booking.')}</div>}
      {step === 'code'
        ? <GuestCode email={codeTo} sentAt={sentAt} busy={busy} msg={msg} info={info} cta={t('Confirm and send')}
            onVerify={verify} onResend={() => sendCode(true)} onChange={() => { dropSent(); setStep('form'); setMsg(null); setInfo(null); setSends(0); }} />
        : !signed && live
          ? <><button className="btn" disabled={busy || off}>{busy ? t('Sending…') : t('Get a code by email')}</button>
              {many && <button type="button" className="btn ghost" onClick={() => { setMsg(null); toCode({ email: (v.g_email ?? '').trim(), name: v.g_name, at: Date.now() - 60_000, n: 2 }); }}>{t('I have a code')}</button>}
              <span className="mu xs">{t('Nothing is sent yet: the request goes once you type the code from the email.')}</span></>
          : <button className="btn" disabled={going || pending || busy || look || off}>{look ? t('Checking…') : going || pending || busy ? t('Sending…') : other ? ctaOther ?? cta : cta}</button>}
    </form>
  );
}
