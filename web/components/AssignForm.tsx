'use client';
import Link from 'next/link';
import { useActionState, useMemo, useState } from 'react';
import { assign } from '@/app/business/actions';
import { careful } from '@/lib/careful';
import { sendKeeping } from '@/lib/keep-form';
import { atPacific, pacificParts } from '@/lib/time';
import FormError from './FormError';

/** One technician in the list: the line the office reads, their visits, calendar blocks and hours for the warning, and whether
 *  they stopped taking new jobs. */
export type AssignTech = { id: string; label: string; paused: boolean; visits: [number, number][]; busy: [number, number][]; hours: { wd: number; s: number; e: number }[] };
type Words = { visit: string; calendar: string; off: string; hours: string; paused: string; pick: string; team: string };

const VISIT_MS = 2 * 36e5;
/** A datetime-local value ("2026-12-24T15:00", Bay Area wall clock) as a moment, with its Pacific weekday and minutes. */
function moment(v: string): { t: number; wd: number; min: number } | null {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const t = atPacific(+m[1], +m[2], +m[3], +m[4], +m[5]).getTime();
  return { t, wd: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay(), min: +m[4] * 60 + +m[5] };
}

/**
 * The office gives a visit to a technician (or proposes one, or sets a new time). The list says for each technician
 * whether they are free at the visit's time, how many visits they have that day, whether they do this job and how far
 * they are; the warning under it says, before Save, when the technician picked is busy at the time picked (the database
 * still checks it on Save) or takes no new jobs now. Ready times fill the time field in one tap. With nobody to choose the
 * form gives way to one line and the way to the team. What the database answers stands under the button, and what was
 * picked stays.
 */
export default function AssignForm({ id, seen, shown, label, choose, techs, notes, time, timeLabel, min, slots, button, at, words, back }: {
  id: string; seen: string | null; shown: string; label: string; choose: string; techs: AssignTech[];
  /** who of the team is not in the list and why, and what an empty list means (lib/office assignNotes) */
  notes: { out: string[]; none: string };
  /** the time field: none (the client's time stays or the client picks it), optional (empty keeps the client's time) or required */
  time: 'none' | 'optional' | 'required'; timeLabel: string; min: string;
  slots: { label: string; value: string }[]; button: string;
  /** the visit's own time (ms), checked when no new time is typed */
  at: number | null; words: Words;
  /** the page that says at its top what was saved (the day board sends its own address); the office page by default */
  back?: string;
}) {
  const [state, run, pending] = useActionState(careful(assign), undefined, `/business?open=${id}#job-${id}`);
  const [pro, setPro] = useState('');
  const [when, setWhen] = useState('');
  const picked = techs.find((x) => x.id === pro);
  const warn = useMemo(() => {
    const tech = techs.find((x) => x.id === pro);
    if (!tech) return '';
    const mo = when ? moment(when) : null;
    const t = mo?.t ?? at;
    if (t == null) return '';
    const name = tech.label.split(' · ')[0];
    if (tech.visits.some(([a, b]) => a < t + VISIT_MS && t < b)) return words.visit.replace('{name}', name);
    if (tech.busy.some(([a, b]) => a < t + VISIT_MS && t < b)) return words.calendar.replace('{name}', name);
    if (tech.hours.length) {
      // the time typed, else the visit's own time (it stays): its weekday and minutes in Bay Area time, wherever the
      // office's computer is
      const p = mo ? null : pacificParts(new Date(t));
      const wd = mo ? mo.wd : p!.weekday;
      const mins = mo ? mo.min : p!.h * 60 + p!.min;
      const day = tech.hours.filter((h) => h.wd === wd);
      if (!day.length) return words.off.replace('{name}', name);
      if (!day.some((h) => h.s <= mins && mins + 120 <= h.e)) return words.hours.replace('{name}', name);
    }
    return '';
  }, [pro, when, techs, at, words]);
  const out = notes.out.map((x) => <p key={x} className="mu xs assign-out">{x}</p>);
  if (!techs.length) return <div className="assign-form"><p className="note sm assign-out">{notes.none} <Link href="/business/team">{words.team}&nbsp;→</Link></p>{out}</div>;
  return (
    <form action={run} onSubmit={(e) => sendKeeping(e, run)} className="assign-form" aria-busy={pending}>
      <input type="hidden" name="id" value={id} />
      {seen && <input type="hidden" name="seen" value={seen} />}
      <input type="hidden" name="shown" value={shown} />
      {back && <input type="hidden" name="back" value={back} />}
      <label className="f">{label}
        <select className="inp" name="pro" required value={pro} onChange={(e) => setPro(e.target.value)}>
          <option value="" disabled>{choose}</option>
          {techs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select></label>
      {time !== 'none' && <div className="f">
        <label className="f">{timeLabel}
          <input className="inp" type="datetime-local" name="time" required={time === 'required'} min={min} value={when} onChange={(e) => setWhen(e.target.value)} /></label>
        {slots.length > 0 && <span className="chips assign-slots" role="group" aria-label={words.pick}>
          {slots.map((s) => <button key={s.value} type="button" className={`chip${when === s.value ? ' on' : ''}`} aria-pressed={when === s.value} onClick={() => setWhen(s.value)}>{s.label}</button>)}
        </span>}
      </div>}
      {warn && <p className="note sm assign-warn" role="status" style={{ margin: 0 }}>⚠ {warn}</p>}
      {picked?.paused && <p className="note sm assign-warn" role="status" style={{ margin: 0 }}>⏸ {words.paused.replace('{name}', picked.label.split(' · ')[0])}</p>}
      <button className="btn" disabled={pending}>{button}</button>
      {out}
      <FormError error={state?.error} className="err sm assign-warn" />
    </form>
  );
}
