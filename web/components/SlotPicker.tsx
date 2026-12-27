'use client';
import { useEffect, useRef, useState } from 'react';
import { useLang, useT } from './I18n';

export type DayView = { key: string; top: string; date: string; state: 'free' | 'part' | 'full' | 'off' | 'gap' | 'over' | 'unknown'; slots: { iso: string; label: string }[] };
const HINT = { free: 'Free day', part: 'Partly booked', full: 'Fully booked', off: 'Day off', gap: 'A day off falls into the job', over: 'No more visits to start this day', unknown: 'Booked times could not be checked' } as const;
const LOC = { en: 'en-US', es: 'es-US', ru: 'ru-RU' } as const;

/**
 * Booking calendar: first the day (green = free, yellow = partly booked, red = full, dim = day off), then the time.
 * Each day says its whole date and state in words (not only the colour); the row is one stop for the Tab key and the
 * arrow keys move along it. Times are Bay Area (Pacific) time, said under them, and each time names its day.
 * A time picked with the finger or the mouse folds the calendar into one line, "✓ Sunday, December 27 · 10:00 AM", that opens
 * it again: the form goes on with the next step. (The arrow keys go through the times one by one: nothing folds under them.)
 */
export default function SlotPicker({ days, picked, onOrder }: { days: DayView[]; picked?: string;
  /** On an order: there is no estimate request to send instead, the two already know each other; and the button stands right
   *  under the times, so nothing folds. */
  onOrder?: boolean }) {
  const t = useT(); const lang = useLang();
  const first = days.find((d) => d.slots.some((s) => s.iso === picked)) ?? null;
  const [day, setDay] = useState<string | null>(first?.key ?? null);
  const [sel, setSel] = useState<string | null>(first ? picked! : null);
  const [folded, setFolded] = useState(Boolean(first) && !onOrder);
  const row = useRef<HTMLDivElement>(null), line = useRef<HTMLButtonElement>(null), byHand = useRef(false), refocus = useRef<'line' | 'day' | null>(null);
  // The chosen day only while it still has open times (fresh data from the server can take them away).
  const cur = days.find((d) => d.key === day && d.slots.length > 0);
  const slot = cur?.slots.find((s) => s.iso === sel);
  // A time that is not offered any more is no time: the calendar opens again.
  const shut = folded && Boolean(slot);
  const any = days.some((d) => d.slots.length);
  // The time chosen on the pro's page or in a link, taken or too soon by now: said, until another one is picked.
  const lost = Boolean(picked) && any && !slot && !days.some((d) => d.slots.some((s) => s.iso === picked));
  // The pro's booked times could not be read: no day is shown as full, and the client is told why there is no time.
  const unknown = days.some((d) => d.state === 'unknown');
  const open = (d: DayView) => d.state === 'free' || d.state === 'part';
  const said = (key: string, o: Intl.DateTimeFormatOptions) => { const [y, m, d] = key.split('-').map(Number);
    return new Intl.DateTimeFormat(LOC[lang as keyof typeof LOC] ?? 'en-US', { timeZone: 'UTC', ...o }).format(new Date(Date.UTC(y, m - 1, d, 12))); };
  const fullDate = (key: string) => said(key, { weekday: 'long', month: 'long', day: 'numeric' });
  // The first of the row is today, the next one tomorrow: said with the date where there is room for it.
  const near = (key: string) => (key === days[0]?.key || key === days[1]?.key ? `${days.find((d) => d.key === key)!.top}, ${fullDate(key)}` : fullDate(key));
  // One Tab stop: the chosen day, else the first open one.
  const stop = cur?.key ?? days.find(open)?.key;
  const move = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'Home' ? -99 : e.key === 'End' ? 99 : 0;
    if (!step) return; e.preventDefault();
    const btns = [...(row.current?.querySelectorAll<HTMLButtonElement>('button.day:not([disabled])') ?? [])];
    const all = [...(row.current?.querySelectorAll<HTMLButtonElement>('button.day') ?? [])];
    const at = btns.indexOf(all[i]);
    const next = Math.abs(step) === 99 ? (step < 0 ? btns[0] : btns[btns.length - 1]) : btns[Math.min(btns.length - 1, Math.max(0, (at < 0 ? 0 : at) + step))];
    next?.focus();
  };
  // The focus goes where the hand was: to the line when the times fold away, back to the chosen day when they open. When the
  // folding pulls the line above the screen, the page follows it.
  useEffect(() => {
    const to = refocus.current; refocus.current = null; if (!to) return;
    const el = to === 'line' ? line.current : row.current?.querySelector<HTMLElement>('button.day[aria-pressed="true"]');
    el?.focus({ preventScroll: true });
    if (el && el.getBoundingClientRect().top < 70) el.scrollIntoView({ block: 'center' });
  }, [shut]);
  const legend = ([['free', 'free'], ['part', 'part'], ['full', 'full'], ['off', 'off']] as const).filter(([s]) => days.some((d) => d.state === s));
  return (
    // data-base: the time the page link chose, so a draft made under the same link brings back the client's own time
    <div className="daypick" data-base={picked ?? ''}>
      {shut && <button type="button" ref={line} className="day-line" onClick={() => { refocus.current = 'day'; setFolded(false); }}>
        <span aria-hidden>✓</span><b>{near(cur!.key)} · {slot!.label}</b><span className="dl-go">{t('Change')}</span>
      </button>}
      <div className="daypick-in" hidden={shut}>
        {lost && <p className="note sm" role="note" style={{ margin: 0 }}>{t('The time you chose is not open any more. Pick another one.')}</p>}
        <div className="days" role="group" aria-label={t('Choose a day')} ref={row}>
          {days.map((d, i) => (
            <button type="button" key={d.key} data-day={d.key} className={`day ${d.state === 'over' || d.state === 'gap' ? 'off' : d.state}`} aria-pressed={d.key === day} disabled={!open(d)}
              aria-label={`${near(d.key)}: ${t(HINT[d.state])}`} tabIndex={d.key === stop ? 0 : -1}
              title={t(HINT[d.state])} onKeyDown={(e) => move(e, i)}
              onClick={(e) => { const form = e.currentTarget.closest('form'); setDay(d.key); setTimeout(() => form?.dispatchEvent(new Event('input', { bubbles: true })), 0); }}>
              {/* a wide screen has room for "Tomorrow"; on a phone two weeks stand in two rows, so the weekday is enough */}
              <span className="day-top">{d.top}</span><span className="day-wd">{said(d.key, { weekday: 'short' })}</span><b>{d.date}</b><i aria-hidden />
            </button>))}
        </div>
        {legend.length > 0 && <div className="day-legend mu xs">{legend.map(([s, c]) => <span key={s} className={c}><i />{t(HINT[s])}</span>)}</div>}
        {cur
          ? <fieldset className="tbtn tfield" key={cur.key} onKeyDown={() => { byHand.current = false; }}>
              <legend className="tf-day">{near(cur.key)}</legend>
              {cur.slots.map((s) => <label key={s.iso} onPointerDown={() => { byHand.current = true; }}>
                <input type="radio" name="t" value={s.iso} checked={s.iso === sel} onChange={() => setSel(s.iso)} required aria-label={`${s.label}, ${fullDate(cur.key)}`}
                  onClick={(e) => { if (onOrder) return; if (byHand.current) refocus.current = 'line'; if (byHand.current || !e.nativeEvent.isTrusted) setFolded(true); }} />{s.label}</label>)}
              <span className="mu xs tz-note">{t('Bay Area (Pacific) time: when the pro arrives. The pro confirms it.')}</span>
            </fieldset>
          : <span className="mu sm">{any ? `☝ ${t('Choose a day to see the open times.')}` : unknown ? t(onOrder ? 'We could not check this pro’s booked times just now. Try again in a few minutes, or write in the chat.' : 'We could not check this pro’s booked times just now. Send an estimate request instead, or try again in a few minutes.')
              : t(onOrder ? 'No open times just now. Write in the chat to agree on a time.' : 'No open times. Send an estimate request instead.')}</span>}
      </div>
      {/* keeps the form from being sent without a time */}
      {!cur && <input className="ghost-req" tabIndex={-1} aria-hidden required name="t" defaultValue="" onInvalid={(e) => (e.target as HTMLInputElement).setCustomValidity(t(any ? 'Please pick a time.' : 'There is no open time to pick.'))} />}
    </div>
  );
}
