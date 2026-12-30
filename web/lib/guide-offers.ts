import type { Service } from './catalog';
import type { Lang } from './i18n-base';
import { usdShort } from './money';
import type { Line } from './results';
import { clockText, pacificParts } from './time';

/** A time cutoff is local to this search. It never becomes a remembered preference. */
export const START_LIMITS = ['12', '15', '18'];
export const startLimit = (s?: string) => s && START_LIMITS.includes(s) ? s : '';

export function deadlineLabel(until: string, lang: Lang) {
  const time = clockText(Number(until), 0, lang);
  if (lang === 'ru') return `Начало не позднее ${time} PT`;
  if (lang === 'es') return `Inicio a más tardar a las ${time} PT`;
  return `Start by ${time} PT`;
}

/** Schedules are sorted Pacific starts from openSlots. A single start must match BOTH
 *  constraints. Cache the wall clock once per distinct instant across all filter counts. */
export function slotPicker(now: Date) {
  const today = pacificParts(now);
  const sat = today.weekday === 0 ? -1 : 6 - today.weekday;
  const times = new Map<string, { day: number; minute: number }>();
  function clock(iso: string) {
    const cached = times.get(iso);
    if (cached) return cached;
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return null;
    const p = pacificParts(date);
    const day = (Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(today.y, today.m - 1, today.d)) / 864e5;
    const parts = { day, minute: p.h * 60 + p.min };
    times.set(iso, parts);
    return parts;
  }
  return (slots: string[], when?: string, until = ''): string | null => {
    if (!when && !until) return slots[0] ?? null;
    return slots.find(iso => {
      const t = clock(iso);
      if (!t || t.day < 0 || (until && t.minute > Number(until) * 60)) return false;
      return when === 'today' ? t.day === 0 : when === 'tomorrow' ? t.day === 1 :
        when === 'weekend' ? t.day === sat || t.day === sat + 1 : true;
    }) ?? null;
  };
}

/** Compare the same two people the list would put first. A company can display
 *  one technician's time and another's starting price. Never combine those. */
export function offerDifference(svc: Pick<Service, 'id' | 'unit'>, price: Line | undefined, soon: Line | undefined, lang: Lang, now = Date.now()): string | undefined {
  if (svc.unit !== 'job' && svc.unit !== 'visit') return;
  function single(line?: Line) {
    if (!line || line.co || line.kind !== 'pro' || line.team.length !== 1 || line.demo || !line.open || !line.comes || line.busyUnknown) return;
    const c = line.team[0];
    if (c.p.isDemo || c.p.busyUnknown || c.ownJob || !c.shown || c.price == null || !Number.isFinite(c.price) || c.price <= 0) return;
    const set = c.p.services.find(x => x.id === svc.id)?.price;
    if (set == null || set <= 0 || c.price !== Math.max(set, c.p.minJob ?? 0)) return;
    const at = Date.parse(c.shown);
    if (!Number.isFinite(at) || at <= now || line.shown !== c.shown || line.price !== c.price) return;
    return { id: c.p.id, name: c.p.name.trim(), at, price: c.price };
  }
  const low = single(price), fast = single(soon);
  if (!low?.name || !fast?.name || low.id === fast.id || low.name === fast.name) return;
  const minutes = Math.floor((low.at - fast.at) / 60000);
  if (minutes <= 0 || low.price >= fast.price) return;
  const amount = usdShort(fast.price - low.price);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  const duration = [h && (h + (lang === 'ru' ? ' ч' : ' h')), m && (m + (lang === 'ru' ? ' мин' : ' min'))].filter(Boolean).join(' ');
  if (lang === 'ru') return `${low.name} указывает цену на ${amount} ниже. ${fast.name} предлагает время на ${duration} раньше. Цена и время требуют подтверждения.`;
  if (lang === 'es') return `${low.name} indica un precio ${amount} menor. ${fast.name} tiene un horario ${duration} antes. Confirme precio y hora con el profesional.`;
  return `${low.name} lists a price ${amount} lower. ${fast.name} has an opening ${duration} earlier. Confirm the price and time with the pro.`;
}
