'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useT } from './I18n';
import { keptArea } from '@/lib/area';
import { nonLatin, notEnglish } from '@/lib/clean-words';
import { standsAt, unsent } from '@/lib/drafts';
import { byBack, given, moved } from '@/lib/fields';
import { cameBack, PROFILE_STEPS, sends, settled, stillOpen, wentOut } from '@/lib/kept-words';
import { LOST, LOST_PRESS } from '@/lib/lost';

type Saved = Record<string, string | boolean>;
const setVal = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const PARTS = ['_photo', '_custom', '_map', '_work', '_trade', '_at'];
/** Deletes a draft and its parts (photo, own services, map, work photos, where it was begun). */
const clearDraft = (key: string) => { try { for (const k of ['', ...PARTS, '_went']) unsent.removeItem(key + k); } catch { /* storage off */ } };
const readParts = (key: string) => Object.fromEntries(PARTS.map((p) => { try { return [p, unsent.getItem(key + p)]; } catch { return [p, null]; } }));
/** (A box that must be ticked is a statement, "I agree", "I hold a valid license": it is given anew.) */
const fields = (f: HTMLFormElement) => [...f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[name], textarea[name]')]
  .filter((el) => !['hidden', 'file', 'password', 'submit'].includes((el as HTMLInputElement).type) && !(el.type === 'checkbox' && el.required));
const isTick = (el: HTMLInputElement | HTMLTextAreaElement): el is HTMLInputElement => el.type === 'checkbox' || el.type === 'radio';
const isText = (el: HTMLInputElement | HTMLTextAreaElement) => el instanceof HTMLTextAreaElement || ['text', 'search', ''].includes(el.type);
/**
 * Each field with its key in the draft: text by name, a tick by name (by "name=value" when several ticks share a
 * name), a radio by "name=value". Fields inside a part with its own draft (the rows of own services: data-own-draft)
 * are left out, also when there is only one row: adding or removing a row changes only that draft, so a copy here
 * would put a removed row back. Other text fields that share a name are left out too (one key for all of them would
 * put one field's text into every one).
 */
const keyed = (f: HTMLFormElement) => {
  const els = fields(f).filter((el) => !el.closest('[data-own-draft]')); const n: Record<string, number> = {};
  els.forEach((el) => { n[el.name] = (n[el.name] ?? 0) + 1; });
  return els.flatMap((el) => (el.type === 'radio' || (el.type === 'checkbox' && n[el.name] > 1) ? [[`${el.name}=${el.value}`, el] as const]
    : n[el.name] === 1 ? [[el.name, el] as const] : []));
};
/** Draft keys of the fields on screen now (with the bare name of a group: a radio or ticks that share a name). */
const onScreen = (f: HTMLFormElement) => { const on = new Set(keyed(f).flatMap(([k]) => [k, k.split('=')[0]])); return (k: string) => on.has(k) || on.has(k.split('=')[0]); };
/** The form as it is now: text, ticks as true/false, the chosen radio as true. `page`: as the page wrote it, without a word of the person's. */
const snap = (f: HTMLFormElement, page = false) => {
  const out: Saved = {}, on = (el: HTMLInputElement) => (page ? el.defaultChecked : el.checked);
  keyed(f).forEach(([k, el]) => {
    if (el.type === 'radio') { if (on(el as HTMLInputElement)) out[k] = true; }
    else out[k] = el.type === 'checkbox' ? on(el as HTMLInputElement) : page ? given(el) : el.value;
  });
  return out;
};

/** What a snapshot says of a field of the draft: the value, or, of a group of buttons, which other one is chosen (null: none). undefined: the form has no such field. */
const said = (s: Saved, on: (k: string) => boolean) => (k: string): unknown => (k in s ? s[k] : !on(k) ? undefined : (Object.keys(s).find((x) => s[x] === true && x.split('=')[0] === k.split('=')[0]) ?? null));

/** The picture of the draft (components/FigureField, the logo of a company): its address, '' when it is to go, null when none is kept. */
const keptPic = (key: string): string | null => {
  const raw = unsent.getItem(`${key}_photo`); if (!raw || raw === 'null') return null; if (!raw.startsWith('{')) return raw === 'none' ? '' : raw;
  const d = JSON.parse(raw) as { gone?: boolean; figure?: string | null; photo?: string }; return d.gone ? '' : d.figure || d.photo || null;
};

/** The parts with a draft of their own that say in the form what they hold: the area on the map (`area`: as the page has it, for as long as the map is not loaded), and the list of own jobs as a save
 *  compares it (components/CustomServices). */
const HOLDS: Record<string, (f: HTMLFormElement, area?: string) => string | undefined> = {
  _map: (f, area) => f.querySelector<HTMLInputElement>('input[name=service_polygon]')?.value ?? area, _custom: (f) => f.querySelector<HTMLInputElement>('input[name=custom_edit]')?.dataset.list,
};
const holds = (f: HTMLFormElement, area?: string): Record<string, string> => Object.fromEntries(Object.keys(HOLDS).flatMap((p) => { const v = HOLDS[p](f, area); return v === undefined ? [] : [[p, v]]; }));

/** The first thing in a form with a FormDraft, before the parts of it that keep a draft of their own (photo, map, own services) read theirs. A save whose page was left before the answer came has often
 *  gone through, whole or up to one of its steps: what stands on the site by now, or stood there and was changed since on another device, is no draft any more, or the older words would come back over
 *  the newer ones. */
export function SavedMeanwhile({ form, id, photo, area }: { form: RefObject<HTMLFormElement | null>; id: string; /** the address of the picture as it is saved */ photo?: string | null; /** the area on the map as it is saved (lib/area areaText) */ area?: string }) {
  useEffect(() => {
    const f = form.current, key = `nf_draft_${id}`; if (!f) return;
    try {
      const kept = JSON.parse(unsent.getItem(key) ?? '{}') as Saved, pic = keptPic(key), w = wentOut(key), there = said(snap(f, true), onScreen(f)), at = (k: string) => (k === '_photo' ? photo ?? '' : k in HOLDS ? HOLDS[k](f, area) : there(k));
      // (a kept area says itself what it is; the list of own jobs is looked at while it is still the very one that went out)
      const parts = Object.fromEntries(Object.keys(HOLDS).flatMap((p) => { const x = w?.f[p], raw = unsent.getItem(key + p), v = p === '_map' ? keptArea(raw) : x && raw !== null && raw === w?.p?.[p] ? String(x[1]) : null; return v === null ? [] : [[p, v]]; }));
      const open = stillOpen<string | boolean>({ ...kept, ...parts, ...(pic === null ? {} : { _photo: pic }) }, at, w, PROFILE_STEPS), left = Object.fromEntries(Object.entries(open).filter(([k]) => k in kept)), n = Object.keys(left).length;
      if (n < Object.keys(kept).length) { if (n) unsent.setItem(key, JSON.stringify(left)); else unsent.removeItem(key); }
      for (const p of [...Object.keys(parts), ...(pic === null ? [] : ['_photo'])]) if (!(p in open)) unsent.removeItem(key + p);
      if (w && settled(at, w, PROFILE_STEPS)) cameBack(key);
    } catch { /* no draft, or storage off */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/**
 * Keeps what a person typed in a form: saved in this browser as they type, put back after a reload, a language switch
 * or a failed save. Only the fields they changed are kept, so a field they did not touch shows what is saved on the
 * site now (for example after an edit on another device). Also warns when text is not in English.
 * `done` = the form was saved (a new value for each save): the draft keeps only what was changed after Save was pressed
 * (typed while the save was on its way), the rest is on the site now.
 * A field that shows up only later (the box "Send it to the admin for a manual check" appears after the license number
 * is checked) gets its draft value when it appears, and the draft keeps that value until then; so does a field that is
 * hidden for a while (the box goes away while a new number is checked and comes back).
 * Two tabs of the same form share one draft (the last change wins), but a save in one tab does not delete what another tab
 * typed or changed since (the fields, and the parts: own services, photo, map...). A text field says "change" once more when it
 * is left, for example by the press on "Save": nothing was typed then, and nothing is written over the other tab's words (`last`).
 */
export default function FormDraft({ form, id, done, again, photo, area }: { form: RefObject<HTMLFormElement | null>; id: string; done?: unknown; again?: unknown; /** the address of the picture as it is saved */ photo?: string | null; /** the area on the map as it is saved */ area?: string }) {
  const t = useT(); const key = `nf_draft_${id}`;
  const [restored, setRestored] = useState(false); const [foreign, setForeign] = useState<string[]>([]);
  const ready = useRef(false); const base = useRef<Saved>({}); const opened = useRef(false);
  // While a draft is put back the form is only half restored, so nothing is saved until it is done; fields the person
  // changes meanwhile are kept as they are. `own` marks the changes made by putting the draft back.
  const busy = useRef(false); const own = useRef(false); const touched = useRef(new Set<unknown>()); const run = useRef(0);
  // Draft fields not on screen yet when the draft was put back, and what was sent when Save was pressed.
  const late = useRef<Saved>({}); const sent = useRef<{ fields: Saved; parts: Record<string, string | null>; holds: Record<string, string> } | null>(null);
  const held = useRef<Record<string, string>>({}); // the map and the list of own jobs as they are saved (HOLDS)
  const last = useRef(''); // the form as this tab looked at it last
  // The draft and its parts as another tab of this form last wrote them (that tab may not have saved them yet).
  const other = useRef<Record<string, string | null>>({}), another = (part: string, v: string | null) => part in other.current && other.current[part] === v;
  useEffect(() => {
    const seen = (e: StorageEvent) => { if (e.key === key || e.key?.startsWith(key + '_')) other.current[e.key.slice(key.length)] = e.newValue; };
    window.addEventListener('storage', seen); return () => window.removeEventListener('storage', seen);
  }, [key]);
  const check = () => {
    const f = form.current; if (!f) return;
    setForeign(fields(f).filter((el) => isText(el) && (['name', 'business_name', 'area', 'languages'].includes(el.name) ? nonLatin(el.value) : notEnglish(el.value)))
      .map((el) => (el.closest('label')?.childNodes[0]?.textContent ?? el.getAttribute('aria-label') ?? el.name).trim()));
  };
  /** `mine`: the fields that were filled in before the draft is looked at: they keep what they say. `words`: put back instead of the draft. */
  const restore = (mine: (HTMLInputElement | HTMLTextAreaElement)[] = [], words?: Saved) => {
    const f = form.current; if (!f) return false;
    let data: Saved = words ?? {}; try { if (!words) data = JSON.parse(unsent.getItem(key) ?? '{}'); } catch { return false; }
    // Nothing typed in the form itself: a kept photo, map (also one that was cleared), work photos or own services still count as a draft.
    if (!Object.keys(data).length) return ['_photo', '_map', '_work', '_custom'].some((k) => !['', '[]', 'null'].includes(unsent.getItem(key + k) ?? ''));
    const me = ++run.current; busy.current = true; touched.current = new Set<unknown>(mine.flatMap((el) => (el.type === 'radio' ? [el, `radio:${el.name}`] : [el])));
    const put = (step: 'radio' | 'tick' | 'text') => keyed(f).forEach(([k, el]) => {
      if (touched.current.has(el) || (el.type === 'radio' && touched.current.has(`radio:${el.name}`))) return; // the person's change wins
      const v = data[k]; own.current = true;
      try {
        if (isTick(el)) { if (el.type === 'radio' ? step === 'radio' && v === true && !el.checked : step === 'tick' && typeof v === 'boolean' && el.checked !== v) el.click(); }
        else if (step === 'text' && typeof v === 'string' && el.value !== v) setVal(el, v);
      } finally { own.current = false; }
    });
    // Radios first (the trade decides which jobs are shown), then ticks (a day that is on shows its hours, a job its
    // price; twice, for ticks that appear with the first ones), then text: each step waits until its fields are on screen.
    put('radio');
    setTimeout(() => {
      if (me !== run.current) return;
      put('tick');
      setTimeout(() => {
        if (me !== run.current) return;
        put('tick'); put('text');
        // Fields still missing (their whole group): put back when they appear, kept in the draft until then.
        const on = onScreen(f);
        late.current = { ...(words ? late.current : {}), ...Object.fromEntries(Object.entries(data).filter(([k]) => !on(k))) };
        busy.current = false; f.dispatchEvent(new Event('change')); // now save the draft once, as the form shows it
        check();
      }, 80);
    }, 80);
    return true;
  };
  // Put the draft back once the form is on screen.
  useEffect(() => {
    const f = form.current; if (!f) return;
    if (id === 'pro-edit') clearDraft('nf_draft_pro-new'); // the new-profile draft is no longer needed
    if (!opened.current && id.endsWith('-new')) standsAt(id);
    // What the draft is compared with: the form as the page wrote it, and again after a save went through (the form now shows
    // what is saved). Not after a failed save: the form still holds unsaved text. What the fields say beside that when the form
    // opens was typed before the page's script was there, or put back by the browser after "Back": the person's, like the draft.
    const early = opened.current ? [] : keyed(f).flatMap(([, el]) => (moved(el) ? [el] : [])); if (!opened.current) { base.current = snap(f, true); held.current = holds(f, area); }
    opened.current = true; last.current = JSON.stringify(snap(f));
    if (done) {
      cameBack(key); setRestored(false); // saved: “Nothing is saved on the site until you press Save” is over
      run.current++; busy.current = false; late.current = {}; // a draft still being put back stops here
      const s = sent.current; sent.current = null;
      if (!s) { base.current = snap(f); held.current = holds(f, area); clearDraft(key); }
      else {
        // The site now has what was sent. Kept: what changed after Save was pressed (typed while the save was on its way),
        // and a part (photo, own services, map...) changed since then.
        base.current = s.fields; held.current = s.holds; const out: Saved = {};
        for (const [k, v] of Object.entries(snap(f))) if (s.fields[k] !== v) out[k] = v;
        try {
          // (another tab wrote last: what it typed and this save did not send stays)
          const theirs = unsent.getItem(key); if (theirs && other.current[''] === theirs) for (const [k, v] of Object.entries(JSON.parse(theirs) as Saved)) if (!(k in out) && s.fields[k] !== v) out[k] = v;
          if (Object.keys(out).length) unsent.setItem(key, JSON.stringify(out)); else unsent.removeItem(key);
          for (const p of PARTS) {
            const v = unsent.getItem(key + p);
            if (v === s.parts[p] && !another(p, v) && !(p === '_map' && (keptArea(v) ?? s.holds._map) !== s.holds._map)) unsent.removeItem(key + p); // (an area that the map, not loaded yet, had not put into the form did not go out)
          }
        } catch { /* storage off */ }
      }
    } else if (restore(early) || (early.length && byBack())) setRestored(true);
    ready.current = true;
    const save = (e: Event) => {
      if (!ready.current) return;
      if (busy.current) {
        const el = e.target as HTMLInputElement;
        if (!own.current && e.target !== f) { touched.current.add(el); if (el.type === 'radio') touched.current.add(`radio:${el.name}`); }
        return;
      }
      const now = JSON.stringify(snap(f)); if (e.type === 'change' && e.target !== f && now === last.current) { check(); return; }
      last.current = now;
      // A field not on screen now (not yet, or hidden for a while) keeps its draft value.
      let prev: Saved = {}; try { prev = JSON.parse(unsent.getItem(key) ?? '{}'); } catch { /* a broken draft is replaced */ }
      const on = onScreen(f); const out: Saved = {};
      for (const [k, v] of Object.entries({ ...prev, ...late.current })) if (!on(k)) out[k] = v;
      for (const [k, v] of Object.entries(snap(f))) if (base.current[k] !== v) out[k] = v; // only what the person changed
      try { if (Object.keys(out).length) unsent.setItem(key, JSON.stringify(out)); else unsent.removeItem(key); } catch { /* storage full or off */ }
      check();
    };
    // A late field appeared: put its draft value in (once), unless the person already changed it.
    const appear = new MutationObserver(() => {
      if (busy.current || !Object.keys(late.current).length) return;
      for (const [k, el] of keyed(f)) {
        if (!(k in late.current)) continue;
        const v = late.current[k]; delete late.current[k];
        if (touched.current.has(el)) continue;
        own.current = true;
        try {
          if (isTick(el)) { if (el.type === 'radio' ? v === true && !el.checked : typeof v === 'boolean' && el.checked !== v) el.click(); }
          else if (typeof v === 'string' && el.value !== v) setVal(el, v);
        } finally { own.current = false; }
      }
    });
    appear.observe(f, { childList: true, subtree: true });
    // What Save sends: after the save went through, only what changed since then stays in the draft. (A part that another tab of this form wrote last did not go out from here.)
    const sending = () => {
      const now = snap(f), parts = readParts(key), was = said(base.current, onScreen(f)), own = holds(f, held.current._map), mine = Object.fromEntries(Object.entries(parts).filter(([p, v]) => !another(p, v))); sent.current = { fields: now, parts, holds: own };
      let pic: string | null = null; try { pic = '_photo' in mine ? keptPic(key) : null; } catch { /* storage off */ }
      sends(key, { p: mine, f: { ...Object.fromEntries(Object.entries(now).filter(([k, v]) => base.current[k] !== v).map(([k, v]) => [k, [was(k) ?? null, v]])), ...(pic === null ? {} : { _photo: [photo ?? '', pic] }),
        ...Object.fromEntries(Object.entries(own).filter(([p, v]) => held.current[p] !== v).map(([p, v]) => [p, [held.current[p] ?? null, v]])) } });
    };
    f.addEventListener('input', save); f.addEventListener('change', save); f.addEventListener('submit', sending); check();
    if (early.length && !busy.current) f.dispatchEvent(new Event('change')); // kept from now on, not from the next letter on
    return () => { f.removeEventListener('input', save); f.removeEventListener('change', save); f.removeEventListener('submit', sending); appear.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);
  // After a failed save the words stand in the form as they were (lib/keep-form). Only a press that came before the page's script lets React clear it: then what this very tab said is put back (the draft
  // may hold what another tab of this form has typed since). Refused in words ("Could not save"): the site has told what came of that press, a part of it may be saved, and all that the page does not
  // say yet still waits.
  useEffect(() => { if (!again) return; const e = (again as { error?: string }).error; if (e && e !== LOST && e !== LOST_PRESS) cameBack(key);
    const f = form.current, said = last.current; if (f && said && JSON.stringify(snap(f)) !== said) restore([], JSON.parse(said) as Saved); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [again]);

  return <>
    {restored && <div className="note xs draft-note">↺ {t('We kept what you typed before. Nothing is saved on the site until you press Save.')} <button type="button" className="linkbtn xs" onClick={() => { clearDraft(key); location.reload(); }}>{t('Start over')}</button></div>}
    {foreign.length > 0 && <div className="note xs en-warn">⚠ {t('Write in English: clients in California read English, and the site translates only its own menus, not your text. Not in English yet:')} <b>{foreign.join(', ')}</b></div>}
  </>;
}

/** Trash button in the bottom-right corner of a text field: empties it in one click. */
export function ClearBtn() {
  const t = useT();
  return (
    <button type="button" className="clear-btn" title={t('Clear this field')} aria-label={t('Clear this field')} tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => { const el = (e.currentTarget.previousElementSibling as HTMLInputElement | HTMLTextAreaElement | null); if (el) { setVal(el, ''); el.focus(); } }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
    </button>
  );
}
