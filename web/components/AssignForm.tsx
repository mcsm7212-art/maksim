'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { assign, type AssignState } from '@/app/business/actions';
import { sendKeeping } from '@/lib/keep-form';
import { freeAt, visitsOn, type FreeState, type Taken } from '@/lib/office-free';
import { atPacific } from '@/lib/time';
import { USUAL_LENGTH } from '@/lib/visit-length';
import FormError from './FormError';
import { seenAll, useAnswer } from './useAnswer';

/** One technician in the list: what stands in their line before and after "free then", what is taken of their time, and whether
 *  they stopped taking new jobs. */
export type AssignTech = { id: string; name: string; paused: boolean; before: string[]; after: string[] } & Taken;
type Words = { is: Record<FreeState, string>; day: string[]; warn: Record<Exclude<FreeState, 'free'>, string>; paused: string; pick: string; team: string; long: string; keeps: string };

/** A datetime-local value ("2026-12-24T15:00", Bay Area wall clock) as a moment. */
function moment(v: string): number | null {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? atPacific(+m[1], +m[2], +m[3], +m[4], +m[5]).getTime() : null;
}

/** The pick of a Save that was refused because somebody had changed the visit. The page is drawn again, and the card may stand in another
 *  place of it by now (a technician's column, "Show more"), where this form is a new one: it goes on with the pick and the reason. */
type Pick = { id: string; at: number; pro: string; when: string; len: number; answer: AssignState };
let refused: Pick | null = null;
/** (on the server the action itself: a form sent before the page's script has loaded still works, lib/careful.ts) */
const save = typeof window === 'undefined' ? assign : async (p: AssignState, f: FormData): Promise<AssignState> => {
  const r = await assign(p, f), v = (k: string) => String(f.get(k) ?? '');
  refused = r?.changed ? { id: v('id'), at: Date.now(), pro: v('pro'), when: v('time'), len: Number(v('hrs')) || USUAL_LENGTH, answer: r } : null;
  return r;
};

/**
 * The office gives a visit to a technician (or proposes one, or sets a new time), and may say how long it takes. The list says
 * for each technician whether they are free for the whole visit, how many visits they have that day, whether they do this job
 * and how far they are; it is counted again when another time or length is picked. The warning under it says, before Save, when
 * the technician picked is busy then (the database still checks it on Save), when the time is later than this page knows ("time
 * checked when you save"), or when they take no new jobs now. Ready times fill the time field in one tap. With nobody to choose
 * the form gives way to one line and the way to the team. What the database answers stands under the button, and what was picked
 * stays, also when the visit has changed meanwhile: the reason says so, and the next press is for the visit as it is now. A page that
 * was drawn again by itself with somebody else's change starts the form again: an old pick never stands beside the new technician.
 */
export default function AssignForm({ id, seen, shown, label, choose, techs, notes, time, timeLabel, min, slots, hours, lens, button, at, words, back }: {
  id: string; seen: string | null; shown: string; label: string; choose: string; techs: AssignTech[];
  /** who of the team is not in the list and why, and what an empty list means (lib/office assignNotes) */
  notes: { out: string[]; none: string };
  /** the time field: none (the client's time stays or the client picks it), optional (empty keeps the client's time) or required */
  time: 'none' | 'optional' | 'required'; timeLabel: string; min: string;
  slots: { label: string; value: string }[]; button: string;
  /** how long the visit takes (null: nobody said, the calendar keeps two hours) and the lengths to choose from, in words */
  hours: number | null; lens: [number, string][];
  /** the visit's own time (ms), checked when no new time is typed (null: it has none, or it is over and a new one is asked for) */
  at: number | null; words: Words;
  /** the page whose card says what was saved (the day board sends its own address); the office page by default */
  back?: string;
}) {
  const [from] = useState(() => (refused?.id === id && Date.now() - refused.at < 10000 ? refused : null));
  const [answer, run, pending] = useAnswer(save, `/business?open=${id}#job-${id}`); const state = answer ?? from?.answer;
  const [pro, setPro] = useState(from?.pro ?? '');
  const [when, setWhen] = useState(from?.when ?? '');
  const [len, setLen] = useState(from?.len ?? hours ?? USUAL_LENGTH);
  // The visit as this form knows it. `told`: the refusal whose change it has taken in; `over`: the answer that is behind it.
  const now = `${shown}|${seen ?? ''}|${hours ?? ''}`;
  const [known, setKnown] = useState({ now, shown, seen, hours }); const [told, setTold] = useState<AssignState>(from?.answer); const [over, setOver] = useState<AssignState>(undefined);
  if (known.now !== now && !pending) {
    setKnown({ now, shown, seen, hours });
    if (state?.changed && state !== told) setTold(state);
    else { setPro(''); setWhen(''); setLen(hours ?? USUAL_LENGTH); setOver(state); }
  }
  const error = state === over ? undefined : state?.error;
  // the reason is brought into view: the card may have moved with the change, and on a phone the bottom bar lies over what stands under the button
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (from) { refused = null; seenAll(); }
    const e = foot.current; if (!error || !e) return;
    for (let d = e.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    const r = e.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 90) e.scrollIntoView({ block: 'center' });
  }, [error, state, now, from]);
  // the time typed, else the visit's own time (it stays); a technician who is not in the list any more is no pick (the browser would take the first of the list)
  const t = (when && time !== 'none' ? moment(when) : null) ?? at, pick = techs.some((x) => x.id === pro) ? pro : '';
  const rows = useMemo(() => techs.map((x) => {
    const is = t == null ? null : freeAt(x, t, len, id), n = t == null ? null : visitsOn(x, t, id);
    // ("no other visits that day" is not said of a day later than what was read, nor beside a visit that a job of several days meets on its next days)
    return { ...x, is, line: [x.name, ...x.before, is ? words.is[is] : '', n == null || (!n && (is === 'later' || is === 'visit')) ? '' : words.day[Math.min(n, 2)].replace('{n}', String(n)), ...x.after].filter(Boolean).join(' · ') };
  }), [techs, t, len, id, words]);
  const picked = rows.find((x) => x.id === pick);
  const warn = picked?.is && picked.is !== 'free' ? words.warn[picked.is].replace('{name}', picked.name) : '';
  const out = notes.out.map((x) => <p key={x} className="mu xs assign-out">{x}</p>);
  const why = <div ref={foot} className="assign-said"><FormError error={error} className="err sm" /></div>;
  if (!techs.length) return <div className="assign-form"><p className="note sm assign-out">{notes.none} <Link href="/business/team">{words.team}&nbsp;→</Link></p>{out}{why}</div>;
  return (
    <form action={run} onSubmit={(e) => sendKeeping(e, run)} className="assign-form" aria-busy={pending}>
      <input type="hidden" name="id" value={id} />
      {known.seen && <input type="hidden" name="seen" value={known.seen} />}
      <input type="hidden" name="shown" value={known.shown} />
      <input type="hidden" name="had" value={known.hours ?? ''} />
      {back && <input type="hidden" name="back" value={back} />}
      <label className="f">{label}
        <select className="inp" name="pro" required value={pick} onChange={(e) => setPro(e.target.value)}>
          <option value="" disabled>{choose}</option>
          {rows.map((x) => <option key={x.id} value={x.id}>{x.line}</option>)}
        </select></label>
      {time !== 'none' && <div className="f">
        <label className="f">{timeLabel}
          <input className="inp" type="datetime-local" name="time" required={time === 'required'} min={min} value={when} onChange={(e) => setWhen(e.target.value)} /></label>
        {slots.length > 0 && <span className="chips assign-slots" role="group" aria-label={words.pick}>
          {slots.map((s) => <button key={s.value} type="button" className={`chip${when === s.value ? ' on' : ''}`} aria-pressed={when === s.value} onClick={() => setWhen(s.value)}>{s.label}</button>)}
        </span>}
      </div>}
      <div className="f assign-len">
        <label className="f">{words.long}
          <select className="inp" name="hrs" value={len} onChange={(e) => setLen(Number(e.target.value))}>
            {lens.map(([h, x]) => <option key={h} value={h}>{x}</option>)}
          </select></label>
        <span className="mu xs">{words.keeps}</span>
      </div>
      {warn && <p className="note sm assign-warn" role="status" style={{ margin: 0 }}>{picked?.is === 'later' ? '' : '⚠ '}{warn}</p>}
      {picked?.paused && <p className="note sm assign-warn" role="status" style={{ margin: 0 }}>⏸ {words.paused.replace('{name}', picked.name)}</p>}
      <button className="btn" disabled={pending}>{button}</button>
      {why}
      {out}
    </form>
  );
}
