import type { Problem } from './types';

type Match = {
  count: number | null; location: string | null; loc: string | null;
  reason: 'ok' | 'location' | 'outside' | 'demo' | 'unavailable';
};
const unavailable: Match = { count: null, location: null, loc: null, reason: 'unavailable' };
const wording = {
  en: {
    warning: {
      gas: 'Leave immediately. Do not use your phone or switches inside. Call 911 from a safe place, then your gas company.',
      elec: 'Stay away from the hazard. If you see smoke or fire, leave and call 911 from outside.',
      water: 'Stay away from electrical equipment in water. If anyone is in danger, call 911.',
      sewer: 'Avoid contact with sewage. Keep children and pets away.',
    },
    view: 'View pros', all: 'See all options', demo: 'View sample profiles', close: 'Close preview',
    loading: 'Checking your area…', error: 'Couldn’t check your area', samples: 'Demo profiles only',
    zero: 'No matching pros nearby yet', place: 'Where do you need help?', outside: 'Outside our service area',
    related: 'Similar service', requests: 'Accepting requests', zip: 'ZIP code', check: 'Check ZIP', edit: 'Change ZIP',
    count: (n: number) => `${n} ${n === 1 ? 'pro' : 'pros'} nearby`,
  },
  es: {
    warning: {
      gas: 'Sal de inmediato. No uses el teléfono ni interruptores dentro. Desde un lugar seguro llama al 911 y luego a la compañía de gas.',
      elec: 'Mantén la distancia. Si hay humo o fuego, sal y llama al 911 desde afuera.',
      water: 'Aléjate de los aparatos eléctricos en el agua. Si alguien corre peligro, llama al 911.',
      sewer: 'Evita el contacto con aguas residuales. Mantén alejados a niños y mascotas.',
    },
    view: 'Ver profesionales', all: 'Ver todas las opciones', demo: 'Ver perfiles de ejemplo', close: 'Cerrar vista previa',
    loading: 'Buscando en tu zona…', error: 'No pudimos comprobar tu zona', samples: 'Solo perfiles de ejemplo',
    zero: 'Aún no hay profesionales cerca', place: '¿Dónde necesitas ayuda?', outside: 'Fuera de nuestra zona de servicio',
    related: 'Servicio similar', requests: 'Aceptan solicitudes', zip: 'Código postal', check: 'Consultar', edit: 'Cambiar código postal',
    count: (n: number) => `${n} ${n === 1 ? 'profesional' : 'profesionales'} cerca`,
  },
  ru: {
    warning: {
      gas: 'Сразу выйдите. Внутри не пользуйтесь телефоном и выключателями. Из безопасного места позвоните 911, затем в газовую службу.',
      elec: 'Держитесь на расстоянии. При дыме или огне выйдите и позвоните 911 снаружи.',
      water: 'Не приближайтесь к электроприборам в воде. Если кто-то в опасности, звоните 911.',
      sewer: 'Избегайте контакта со стоками. Не подпускайте детей и животных.',
    },
    view: 'Посмотреть мастеров', all: 'Посмотреть все варианты', demo: 'Посмотреть примеры анкет', close: 'Закрыть подсказку',
    loading: 'Проверяем мастеров рядом…', error: 'Не удалось проверить район', samples: 'Только демонстрационные анкеты',
    zero: 'Рядом пока нет мастеров', place: 'Где нужна помощь?', outside: 'Этот район пока не обслуживается',
    related: 'Похожая услуга', requests: 'Принимают заявки', zip: 'ZIP-код', check: 'Проверить', edit: 'Изменить ZIP-код',
    count: (n: number) => {
      const last = n % 10, teens = n % 100 >= 11 && n % 100 <= 14;
      return `${n} ${teens ? 'мастеров' : last === 1 ? 'мастер' : last >= 2 && last <= 4 ? 'мастера' : 'мастеров'} рядом`;
    },
  },
};
export const previewText = (lang: string) => wording[lang === 'ru' || lang === 'es' ? lang : 'en'];

/** One stable preview for the photo pins and their rows. The only route to results is the link in this card. */
export function createPreview(lang: string, getLoc: () => string, dismiss: () => void, go: (href: string) => void) {
  const t = previewText(lang);
  const card = document.createElement('section');
  card.className = 'hs-match'; card.id = 'hs-match'; card.hidden = true;
  card.innerHTML = `<p class="hs-alert" role="alert" hidden></p><div class="hs-summary" role="status" aria-atomic="true"><b></b><strong></strong><span></span></div>
    <button type="button" class="hs-dismiss" aria-label="${t.close}">×</button>
    <button type="button" class="hs-place" hidden aria-label="${t.edit}" title="${t.edit}"><span></span> <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m2 14 1-4 9-9 3 3-9 9zM10 3l3 3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></button>
    <form class="hs-zip" hidden><input aria-label="${t.zip}" placeholder="${t.zip}" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" autocomplete="postal-code" required><button type="submit">${t.check}</button></form>
    <a class="hs-results" hidden><b></b><span aria-hidden="true">→</span></a>`;
  const find = <T extends HTMLElement = HTMLElement>(s: string) => card.querySelector<T>(s)!;
  const warning = find('.hs-alert');
  const title = find('.hs-summary b'), count = find('.hs-summary strong'), note = find('.hs-summary span');
  const edit = find<HTMLButtonElement>('.hs-place'), place = find('.hs-place span'), form = find('.hs-zip'), zip = find<HTMLInputElement>('input');
  const link = find<HTMLAnchorElement>('a'), caption = find('.hs-results b');
  let active: { p: Pick<Problem, 's' | 'n' | 'e' | 'd'>; href: string } | null = null;
  let request: AbortController | null = null, timer = 0;
  const cached = new Map<string, { result: Match; expires: number }>();
  function stop() {
    request?.abort(); request = null; window.clearTimeout(timer);
  }
  function draw(result: Match, fallback: string) {
    if (!active) return;
    const n = result.count, ok = result.reason === 'ok' && n !== null && Number.isSafeInteger(n) && n >= 0;
    const near = ok && n > 0 && Boolean(result.loc);
    const location = result.location || result.loc || fallback;
    const isDemo = result.reason === 'demo', outside = result.reason === 'outside', missing = result.reason === 'location';
    count.textContent = ok ? (n ? t.count(n) : t.zero) : isDemo ? t.samples : outside ? t.outside : missing ? t.place : t.error;
    note.textContent = active.p.e ? t.related : near ? (n === 1 ? (lang === 'ru' ? 'Принимает заявки' : lang === 'es' ? 'Acepta solicitudes' : t.requests) : t.requests) : '';
    place.textContent = location;
    edit.hidden = !location || missing || outside || isDemo;
    edit.setAttribute('aria-label', `${location} · ${t.edit}`);
    form.hidden = !missing && !outside;
    if (!form.hidden) zip.value = '';
    const loc = result.loc || (!missing && /^\d{5}$/.test(fallback) ? fallback : '');
    const query = new URLSearchParams();
    if (near) query.set('nearby', '1');
    if (loc) query.set('loc', loc);
    const extra = query.toString();
    link.setAttribute('href', active.href + (extra ? '&' + extra : ''));
    caption.textContent = isDemo ? t.demo : near || result.reason === 'unavailable' ? t.view : t.all;
    link.hidden = false; card.removeAttribute('aria-busy'); card.dataset.reason = result.reason;
    if (form.contains(document.activeElement) && form.hidden) link.focus({ preventScroll: true });
  }
  async function load(loc: string, checkingZip = false) {
    if (!active) return;
    stop();
    const params = new URLSearchParams({ svc: active.p.s });
    if (loc) params.set('loc', loc);
    const present = (result: Match) => {
      if (checkingZip && result.loc && (result.reason === 'ok' || result.reason === 'demo')) {
        window.dispatchEvent(new window.CustomEvent('nf-house-zip', { detail: loc }));
      }
      draw(result, loc);
    };
    const key = params.toString(), saved = cached.get(key);
    if (saved && saved.expires > Date.now()) { present(saved.result); return; }
    count.textContent = t.loading; note.textContent = '';
    edit.hidden = form.hidden = link.hidden = true; link.removeAttribute('href');
    card.setAttribute('aria-busy', 'true'); card.dataset.reason = 'loading';
    const control = new AbortController(); request = control;
    const finish = (result: Match) => {
      // Neither an older network response nor a pending timer may replace the latest choice.
      if (request !== control) return;
      window.clearTimeout(timer); request = null;
      if (result.reason === 'ok') cached.set(key, { result, expires: Date.now() + 15000 });
      present(result);
    };
    timer = window.setTimeout(() => { control.abort(); finish(unavailable); }, 6000);
    try {
      const r = await fetch(`/api/house/matches?${key}`, { cache: 'no-store', signal: control.signal });
      if (!r.ok) throw new Error('count unavailable');
      const m = await r.json() as Match;
      if (!m || !['ok', 'location', 'outside', 'demo', 'unavailable'].includes(m.reason)) throw new Error('unknown result');
      finish(m);
    } catch { finish(unavailable); }
  }
  find('.hs-dismiss').onclick = dismiss;
  edit.onclick = () => { edit.hidden = link.hidden = true; link.removeAttribute('href'); count.textContent = t.place; note.textContent = ''; form.hidden = false; zip.value = ''; zip.focus(); };
  form.onsubmit = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (/^\d{5}$/.test(zip.value)) void load(zip.value, true);
  };
  link.onclick = (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const url = link.getAttribute('href'); if (url && active) go(url);
  };
  return {
    card,
    show(p: Pick<Problem, 's' | 'n' | 'e' | 'd'>, href: string) {
      if (active?.p === p && active.href === href) return;
      active = { p, href }; card.hidden = false; title.textContent = p.n; card.scrollTop = 0;
      // Keep the existing search warning visible before a request, even offline.
      const danger = p.d ?? (p.s === 'gas-leak-detection-and-repair' ? 'gas' :
        p.s === 'sparking-outlet-or-burning-smell' ? 'elec' : p.s === 'burst-pipe-emergency' ? 'water' :
        p.s === 'main-sewer-line-clearing' ? 'sewer' : undefined);
      warning.hidden = !danger;
      warning.textContent = danger ? t.warning[danger] : '';
      void load(getLoc());
    },
    close() { stop(); cached.clear(); active = null; card.hidden = true; link.removeAttribute('href'); },
  };
}

/** Outside and whole-house jobs use the same preview even though they have no picture pins. */
export function bindMore(root: HTMLElement | null | undefined, lang: string, getLoc: () => string, go: (href: string) => void, signal: AbortSignal) {
  if (!root) return;
  let timer = 0, selected: HTMLElement | null = null, host: HTMLElement | null = null, restoring = false, pinned = false;
  const preview = createPreview(lang, getLoc, () => close(true), go);
  function close(restore = false) {
    window.clearTimeout(timer); preview.close();
    if (host) host.hidden = true;
    selected?.setAttribute('aria-expanded', 'false');
    if (restore) { restoring = true; selected?.focus({ preventScroll: true }); restoring = false; }
    selected = null; pinned = false;
  }
  function open(row: HTMLElement) {
    window.clearTimeout(timer);
    const container = row.closest('details')?.querySelector<HTMLElement>('.hs-inline');
    const s = row.dataset.svc; if (!container || !s || row === selected) return;
    if (container !== host) close();
    selected?.setAttribute('aria-expanded', 'false'); selected = row;
    row.setAttribute('aria-expanded', 'true');
    host = container; host.hidden = false; preview.card.id = row.getAttribute('aria-controls')!;
    host.append(preview.card);
    preview.show({ s, n: row.textContent ?? '' }, `/search?svc=${encodeURIComponent(s)}&new=1`);
  }
  const button = (event: Event) => (event.target as Element).closest<HTMLElement>('[data-svc]');
  const point = (event: PointerEvent) => {
    if (pinned || event.pointerType !== 'mouse' || event.buttons) return;
    window.clearTimeout(timer); const row = button(event);
    if (row && !preview.card.querySelector('form')?.contains(document.activeElement)) timer = window.setTimeout(() => open(row), 170);
  };
  root.addEventListener('pointerover', point, { signal });
  root.addEventListener('pointermove', point, { signal });
  root.addEventListener('pointerout', () => window.clearTimeout(timer), { signal });
  root.addEventListener('focusin', (e) => {
    const row = button(e);
    if (!restoring && row?.matches(':focus-visible')) open(row);
  }, { signal });
  root.addEventListener('click', (e) => {
    const row = button(e); if (!row) return;
    open(row); pinned = true;
    if (!e.detail) preview.card.querySelector<HTMLElement>('.hs-dismiss')?.focus({ preventScroll: true });
  }, { signal });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selected) { e.preventDefault(); close(true); }
  }, { signal });
  root.querySelectorAll<HTMLDetailsElement>('details[data-more]').forEach((d) => {
    d.addEventListener('toggle', () => { if (!d.open && d.contains(selected)) close(); }, { signal });
  });
  return { close };
}
