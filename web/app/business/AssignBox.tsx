import AssignForm from '@/components/AssignForm';
import type { Lang, T } from '@/lib/i18n-base';
import { assignNotes, assignOptions, assignWords, lengthList, quickSlots, timing, type PlanTech } from '@/lib/office';
import { pacificParts, slotLabel } from '@/lib/time';

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The office gives a visit to a technician, or another one, or sets a new time: one form for the office page and the day board, folded
 * behind a button that says what to do. `asks`: what the technician or the client asked the office about this visit. After "another
 * technician" of the client the office's pick applies at once (no proposal to the client), and the technician on it now is not
 * offered again ("Keep the technician" answers the request instead). A technician the client chose is changed only with the client's yes.
 */
export default function AssignBox({ b, plan, barred, asks, tr, lang, back, open, summary, now = Date.now() }: { b: any; plan: PlanTech[]; /** whom of the team the office cannot send to this visit (lib/office cannotSend) */ barred?: Set<string>; asks: { kind: string }[]; tr: T; lang: Lang;
  /** the page the form stands on (the day board's own address); the office page by default */ back?: string; open?: boolean; /** the class of the button */ summary: string; now?: number }) {
  const tm = timing(b, now, asks.length > 0), on = Boolean(b.pro_id);
  const asked = asks.some((r) => r.kind === 'other_tech'), proposal = on && tm.byClient && !asked;
  const time = tm.clientPicks || proposal ? 'none' : tm.askTime || tm.passed || tm.late ? 'required' : 'optional';
  const techs = assignOptions(plan, b, tr, time !== 'none' && !asked, barred), keep = techs.some((t) => t.id === b.pro_id);
  const act = !on ? 'Assign technician…' : proposal ? 'Propose another technician…' : asks.length || !keep ? 'Give it to another technician…' : time === 'required' ? 'Set a new time…' : 'Change technician or time…';
  // (the arrival-time field cannot go back in time: the Bay Area clock, as the database checks it)
  const n = pacificParts(new Date(now)), pad = (x: number) => String(x).padStart(2, '0');
  return (
    <details className="bd-change" open={open || undefined}><summary className={summary}>{tr(act)}</summary>
      <AssignForm id={b.id} seen={b.starts_at ?? null} shown={b.pro_id ?? ''} techs={techs} notes={assignNotes(plan, b, tr, barred)} back={back}
        label={tr(!on ? 'Assign technician' : proposal ? 'Propose another technician' : keep ? 'Technician (keep or change)' : 'Give it to another technician')} choose={tr('Choose…')} time={time}
        timeLabel={tr(tm.passed ? 'New arrival time (the old one has passed)' : tm.late ? 'New arrival time (agreed with the client)' : tm.askTime ? 'Arrival time' : tm.begun ? 'New arrival time (empty: only the length changes)' : 'New arrival time (empty keeps the time)')}
        min={`${n.y}-${pad(n.m)}-${pad(n.d)}T${pad(n.h)}:${pad(n.min)}`} slots={tm.clientPicks ? [] : quickSlots(tr, (iso) => slotLabel(iso, tr)[1])} hours={b.hours ?? null} lens={lengthList(b.hours, lang)}
        at={b.starts_at && time !== 'required' ? new Date(b.starts_at).getTime() : null} button={tr(proposal ? 'Send proposal' : 'Save')} words={assignWords(tr)} />
    </details>
  );
}
