'use client';
import { useRef, useState } from 'react';
import { useLang, useT } from './I18n';

export type DayView = { key: string; top: string; date: string; state: 'free' | 'part' | 'full' | 'off' | 'over' | 'unknown'; slots: { iso: string; label: string }[] };
const HINT = { free: 'Free day', part: 'Partly booked', full: 'Fully booked', off: 'Day off', over: 'No more visits to start this day', unknown: 'Booked times could not be checked' } as const;
const LOC = { en: 'en-US', es: 'es-US', ru: 'ru-RU' } as const;

/**
 * Booking calendar: first the day (green = free, yellow = partly booked, red = full, dim = day off), then the time.
 * Each day says its whole date and state in words (not only the colour); the row is one stop for the Tab key and the
 * arrow keys move along it. Times are Bay Area (Pacific) time, said under them, and each time names its day.
 */
export default function SlotPicker({ days, picked, onOrder }: { days: DayView[]; picked?: string;
  /** On an order: there is no estimate request to send instead, the two already know each other. */
  onOrder?: boolean }) {
  const t = useT(); const lang = useLang();
  const first = days.find((d) => d.slots.some((s) => s.iso === picked)) ?? null;
  const [day, setDay] = useState<string | null>(first?.key ?? null);
  const row = useRef<HTMLDivElement>(null);
  // The chosen day only while it still has open times (fresh data from the server can take them away).
  const cur = days.find((d) => d.key === day && d.slots.length > 0);
  const any = days.some((d) => d.slots.length);
  // The pro's booked times could not be read: no day is shown as full, and the client is told why there is no time.
  const unknown = days.some((d) => d.state === 'unknown');
  const open = (d: DayView) => d.state === 'free' || d.state === 'part';
  const fullDate = (key: string) => { const [y, m, d] = key.split('-').map(Number);
    return new Intl.DateTimeFormat(LOC[lang as keyof typeof LOC] ?? 'en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d, 12))); };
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
  return (
    // data-base: the time the page link chose, so a draft made under the same link brings back the client's own time
    <div className="daypick" data-base={picked ?? ''}>
      <div className="days" role="group" aria-label={t('Choose a day')} ref={row}>
        {days.map((d, i) => (
          <button type="button" key={d.key} data-day={d.key} className={`day ${d.state === 'over' ? 'off' : d.state}`} aria-pressed={d.key === day} disabled={!open(d)}
            aria-label={`${fullDate(d.key)}: ${t(HINT[d.state])}`} tabIndex={d.key === stop ? 0 : -1}
            title={t(HINT[d.state])} onKeyDown={(e) => move(e, i)}
            onClick={(e) => { const form = e.currentTarget.closest('form'); setDay(d.key); setTimeout(() => form?.dispatchEvent(new Event('input', { bubbles: true })), 0); }}>
            <span className="day-top">{d.top}</span><b>{d.date}</b><i aria-hidden />
          </button>))}
      </div>
      <div className="day-legend mu xs"><span className="free"><i />{t('Free day')}</span><span className="part"><i />{t('Partly booked')}</span><span className="full"><i />{t('Fully booked')}</span><span className="off"><i />{t('Day off')}</span></div>
      {cur
        ? <fieldset className="tbtn tfield" key={cur.key}>
            <legend className="sr-only">{t('Time on {day}', { day: fullDate(cur.key) })}</legend>
            {cur.slots.map((s) => <label key={s.iso}><input type="radio" name="t" value={s.iso} defaultChecked={s.iso === picked} required aria-label={`${s.label}, ${fullDate(cur.key)}`} />{s.label}</label>)}
            <span className="mu xs tz-note">{t('Bay Area (Pacific) time: when the pro arrives. The pro confirms it.')}</span>
          </fieldset>
        : <span className="mu sm">{any ? `☝ ${t('Choose a day to see the open times.')}` : unknown ? t(onOrder ? 'We could not check this pro’s booked times just now. Try again in a few minutes, or write in the chat.' : 'We could not check this pro’s booked times just now. Send an estimate request instead, or try again in a few minutes.')
            : t(onOrder ? 'No open times just now. Write in the chat to agree on a time.' : 'No open times. Send an estimate request instead.')}</span>}
      {/* keeps the form from being sent without a time */}
      {!cur && <input className="ghost-req" tabIndex={-1} aria-hidden required name="t" defaultValue="" onInvalid={(e) => (e.target as HTMLInputElement).setCustomValidity(t(any ? 'Please pick a time.' : 'There is no open time to pick.'))} />}
    </div>
  );
}
