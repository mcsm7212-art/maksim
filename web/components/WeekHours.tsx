'use client';
import { useState } from 'react';
import { useT } from './I18n';
import { sameDay, type Week } from '@/lib/week-hours';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // the week starts on Monday
type Day = { on: boolean; start: string; end: string };

const dayOf = (w: Week | null | undefined, i: number): Day => (w ? { on: Boolean(w[i]), start: w[i]?.start ?? '08:00', end: w[i]?.end ?? '18:00' } : { on: i >= 1 && i <= 5, start: '08:00', end: '18:00' });
/** Working hours for each day of the week: a day can be off, or have its own hours (e.g. Thursday afternoon only). The saved
 *  hours are shown as they are, whatever they are. null: a new pro, Monday to Friday 8:00–18:00 to start with. */
export default function WeekHours({ initial }: { initial?: Week | null }) {
  const t = useT();
  const [days, setDays] = useState<Day[]>(() => [0, 1, 2, 3, 4, 5, 6].map((i) => dayOf(initial, i)));
  // The page came back with other saved hours (after a save; perhaps changed on another device too): a day that still shows
  // what was saved before takes the new hours, a day changed here stays as it is.
  const [seen, setSeen] = useState(() => JSON.stringify(initial ?? null));
  if (JSON.stringify(initial ?? null) !== seen) {
    const was = JSON.parse(seen) as Week | null;
    setSeen(JSON.stringify(initial ?? null));
    setDays((d) => d.map((x, i) => (sameDay(x.on ? x : undefined, was?.[i]) ? dayOf(initial, i) : x)));
  }
  const set = (i: number, p: Partial<Day>) => setDays((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const first = days[ORDER.find((i) => days[i].on) ?? 1];
  return (
    <div className="week-hours">
      {ORDER.map((i) => {
        const d = days[i]; const bad = d.on && d.end <= d.start;
        return (
          <div key={i} className={`wh-row${d.on ? '' : ' off'}`}>
            <label className="wh-day"><input type="checkbox" name={`day_${i}`} checked={d.on} onChange={(e) => set(i, { on: e.target.checked })} />{t(DAYS[i])}</label>
            {d.on ? <>
              <input className="inp" type="time" name={`start_${i}`} value={d.start} step={900} onChange={(e) => set(i, { start: e.target.value })} aria-label={`${t(DAYS[i])} ${t('From')}`} />
              <span className="mu">–</span>
              <input className="inp" type="time" name={`end_${i}`} value={d.end} step={900} onChange={(e) => set(i, { end: e.target.value })} aria-label={`${t(DAYS[i])} ${t('To')}`} />
              {bad && <small className="err">{t('The end must be after the start')}</small>}
            </> : <span className="mu sm">{t('Day off')}</span>}
          </div>
        );
      })}
      <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setDays((d) => d.map((x) => (x.on ? { ...x, start: first.start, end: first.end } : x)))}>
        ⇣ {t('Same hours for all working days')}
      </button>
    </div>
  );
}
