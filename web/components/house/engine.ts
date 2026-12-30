// The moving part of the house picture: one photo of a room under a camera, points on the things, a close look at one
// thing with its problems, and shut-off guides. It draws straight into the page (sixty times a second while the camera
// flies), so React only mounts it, tells it what the address asks for and hears what was picked.
import { roomPicture, tilePicture } from './pictures';
import { iconHtml, overlay, PICS } from './draw';
import { rowsOf } from './rows';
import { createPreview, bindMore } from './preview';
import type { Box, Door, Guide, HouseData, Problem, Room, Thing } from './types';

const IW = 1672, IH = 941; // the room photo
/** Where the camera looks when a room opens. */
const START: Record<string, number> = { kitchen: 836, bathroom: 836, 'living-room': 900, entryway: 800, garage: 880 };
/** Rooms with a second photo where the doors are open, and which sharp pieces of it exist. */
const OPEN: Record<string, string> = { kitchen: '00 01 02 10 11 12 21 22 31 32', bathroom: '11 12 21 22 31', garage: '10 11 12 20 21 22 31 32' };
/** Things as big as the room: the camera stays wide. */
const BIG = /^(floor|garageFloor|wall|garageWall|ceiling|tile|baseboards|splash)$|All$/;
/** Full-screen photos: the point kept in the middle, and how much closer. */
const MACRO: Record<string, { f: [number, number]; z?: number }> = { main: { f: [430, 556] }, angle: { f: [640, 600], z: 1.3 } };
const PANE = 404; // the panel on a wide screen, with its margins
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Cam = { x: number; y: number; k: number };
type View = 'home' | 'thing' | 'guide' | 'other' | 'detail';
export type HouseText = { back: string; close: string; /** over the broken rows */ pick: string; /** over other work */ more: string; /** nobody on the site repairs this machine */ na: string; other: string; otherAsk: string; otherHint: string; find: string; looking: string; done: string; mainValve: string };
export type HouseOpts = {
  first: Room; lang: string; getLoc: () => string; labels: Record<string, string>; guides: Guide[]; text: HouseText;
  /** All rooms and guides in the visitor's language (one small download, kept for the visit). */
  load: () => Promise<HouseData>;
  /** The address follows the picture: ?h=kitchen for a room, ?h=kitchen.sink for a thing, and &g=sink for a guide (g=other: the client's own words). */
  address: (h: string | null, g: string | null, how: 'push' | 'swap' | 'back' | 'exit') => void;
  /** The list of pros for a problem (a real link: a new tab works too), and going there. */
  href: (room: string, thing: Thing, p: Problem) => string;
  chooseIssue?: (target: HTMLElement | null) => void;
  clarify?: (value: {key: string; svc: string; target: HTMLElement} | null) => void;
  go: (url: string) => void;
  words: (room: string, thing: Thing, text: string) => void;
  /** The room on the screen, for the buttons and the list under the picture; busy = that room is on its way. */
  room: (r: Room | null, busy: string | null) => void;
};
export type HouseApi = { show: (h: string | null, g: string | null) => void; enter: (room: string) => void; clearMore: () => void; destroy: () => void };

export function mountHouse(stu: HTMLElement, o: HouseOpts): HouseApi {
  const q = <T extends Element = HTMLElement>(s: string) => stu.querySelector(s) as unknown as T;
  const gone = new AbortController(); const sig = { signal: gone.signal };
  const stg = q('.hs-st'), world = q('.hs-w'), im = q<HTMLImageElement>('.hs-im'), op = q<HTMLImageElement>('.hs-op'), hi = q('.hs-hi'), hio = q('.hs-hio');
  const cuEl = q('.hs-cu'), ovSvg = q<SVGSVGElement>('.hs-ov'), tankSvg = q<SVGSVGElement>('.hs-ov0'), macEl = q('.hs-mac'), old = q('.hs-w2');
  const spots = q('.hs-spots'), pinsEl = q('.hs-pins'), pane = q('.hs-pane'), hint = q('.hs-hint'), bk = q<HTMLButtonElement>('.hs-bk');
  const al = q<HTMLButtonElement>('.hs-prev'), ar = q<HTMLButtonElement>('.hs-next'), cv = q<HTMLCanvasElement>('.hs-fx'), g = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wide = () => innerWidth > 900;

  const preview = createPreview(o.lang, o.getLoc, () => dismiss(), o.go);
  const target = document.createElement('div');
  preview.card.querySelector('.hs-results')!.before(target);
  const ask = (z: Thing, p: Problem) => o.clarify?.({ key: [room,z.id,p.id].join('.'), svc: p.s, target });
  const more = bindMore(stu.closest('.house')?.querySelector('.hs-out'), o.lang, o.getLoc, o.go, gone.signal);
  let pointing = 0;
  const problemView = () => v === 'thing' || v === 'detail';
  let data: HouseData = { rooms: [o.first], guides: o.guides, labels: o.labels };
  let whole = false; // all rooms are here
  const roomOf = (id: string) => data.rooms.find((r) => r.id === id);
  const thingIn = (r: string, id: string | undefined) => roomOf(r)?.z.find((z) => z.id === id) ?? null;
  const all = async () => { if (!whole) { data = await o.load(); whole = true; } };

  let v: View = 'home', room = o.first.id, thing: Thing | null = null, prob: Problem | null = null, guide: Guide | null = null, step = 0;
  let backTo: string | null = null; // the room a guide was opened from (the breaker panel is in the garage)
  let hz: Thing | null = null, hp: Problem | null = null; // under the mouse
  let turnNo = 0; // the newest action; an older one that was waiting for a picture stops

  /* ---------- camera ---------- */
  let side = 0; // the panel's width when it covers part of the picture
  let geo = { l: 0, t: 0, w: 1, h: 1, side: 0 };
  let cam: Cam = { x: 836, y: 470, k: 1 };
  let mv: { a: Cam; b: Cam; t: number } | null = null;
  const VW = () => geo.w - geo.side;
  const cuBox = (z: Thing): Box => { const c = z.cu!; return [c.x, c.y, c.x + IW / c.a, c.y + IH / c.a]; };
  /** The thing whose close-up photo is on the screen. */
  const close = (): Thing | null => (v === 'guide' ? (guide?.cu ? thingIn(guide.r!, guide.cu) : null) : thing?.cu && !(prob?.rm && v !== 'thing') ? thing : null);
  const base = () => Math.max(VW() / IW, geo.h / IH);
  const clamp = (c: Cam, over = 0): Cam => {
    const z = close();
    if (z) {
      const b = cuBox(z), k = Math.max(c.k, geo.w / (b[2] - b[0]), geo.h / (b[3] - b[1])), hw = VW() / 2 / k, hr = hw + geo.side / k, hh = geo.h / 2 / k;
      const f = (n: number, a: number, e: number) => (a > e ? (a + e) / 2 : Math.max(a, Math.min(e, n)));
      return { k, x: f(c.x, b[0] + hw, b[2] - hr), y: f(c.y, b[1] + hh, b[3] - hh) };
    }
    const hw = VW() / 2 / c.k, hh = geo.h / 2 / c.k, f = (n: number, h: number, m: number) => (2 * h > m + 2 * over ? m / 2 : Math.max(h - over, Math.min(m - h + over, n)));
    return { k: c.k, x: f(c.x, hw, IW), y: f(c.y, hh, IH) };
  };
  const sx = (x: number) => VW() / 2 + (x - cam.x) * cam.k, sy = (y: number) => geo.h / 2 + (y - cam.y) * cam.k;
  const measure = () => { const r = stg.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, side }; };
  const canvas = () => { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(geo.w * d), h = Math.round(geo.h * d); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } };
  /** The picture's frame changed (small on the page, or the whole screen): the photo itself stays where it was. */
  const shift = (n: typeof geo) => {
    requestAnimationFrame(macroPlace); const was = geo;
    cam.x += (n.l + (n.w - n.side) / 2 - (was.l + (was.w - was.side) / 2)) / cam.k; cam.y += (n.t + n.h / 2 - (was.t + was.h / 2)) / cam.k;
    geo = n; canvas();
  };
  function frame(full: boolean) {
    const r = stg.getBoundingClientRect(); geo.l = r.left; geo.t = r.top;
    if (stu.classList.contains('hs-full') !== full) {
      const hold = stu.parentElement!;
      if (full) hold.style.height = `${hold.offsetHeight}px`; // the page under the picture does not jump
      stu.classList.toggle('hs-full', full); document.documentElement.classList.toggle('hs-lock', full);
      if (full) stu.scrollTop = 0; else hold.style.height = '';
    }
    shift(measure());
  }
  function fly(to: Cam, over = 0) {
    const c = clamp(to, over); tiles(c); ovSvg.style.setProperty('--u', String(1 / c.k));
    if (still || document.hidden) { cam = c; mv = null; paint(0); return; }
    mv = { a: { ...cam }, b: c, t: performance.now() }; world.style.willChange = 'transform'; tick();
  }
  const wideView = () => fly({ x: START[room] ?? 836, y: 470, k: base() });
  const hitBox = (z: Thing): Box => z.b.find((b) => z.x >= b[0] && z.x <= b[2] && z.y >= b[1] && z.y <= b[3]) ?? z.b[0] ?? [z.x - 90, z.y - 70, z.x + 90, z.y + 70];
  const thingBox = (z: Thing): Box => z.o ?? hitBox(z);
  function probBox(z: Thing, p: Problem): Box {
    if (p.v) return p.v; const b = thingBox(z); if (z.cu || BIG.test(z.id) || !p.at) return b;
    const w = Math.max(70, (b[2] - b[0]) * 0.62), h = Math.max(60, (b[3] - b[1]) * 0.62);
    const x = Math.max(b[0] - 10, Math.min(b[2] + 10 - w, p.at[0] - w / 2)), y = Math.max(b[1] - 10, Math.min(b[3] + 10 - h, p.at[1] - h / 2));
    return [x, y, x + w, y + h];
  }
  const over = () => (wide() ? (innerWidth < 1400 ? 140 : 70) : 40);
  function zoom(b: Box, z: Thing | null, part = false) {
    const w = b[2] - b[0], h = b[3] - b[1], c = close(), W = wide();
    const m = c ? Math.max(geo.w / (cuBox(c)[2] - cuBox(c)[0]), geo.h / (cuBox(c)[3] - cuBox(c)[1])) : base();
    const k = z && BIG.test(z.id) ? m * 1.04 : Math.min(m * (c ? 4 : 5.4), Math.max(c ? m : m * 1.08, Math.min((VW() * (part ? 0.8 : W ? 0.5 : 0.86)) / w, (geo.h * (part ? 0.8 : W ? 0.88 : 0.84)) / h)));
    fly({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, k }, over());
  }
  const pan = (d: number) => fly({ ...cam, x: cam.x + (d * VW() * 0.5) / cam.k });
  let raf = 0;
  function tick() {
    if (raf || gone.signal.aborted) return;
    raf = requestAnimationFrame(function step(n: number) {
      raf = 0; if (gone.signal.aborted) return;
      if (mv) {
        const t = Math.min(1, Math.max(0, (n - mv.t) / 800)), e = 1 - (1 - t) ** 3, { a, b } = mv;
        cam.k = a.k * (b.k / a.k) ** e; const r = Math.abs(b.k - a.k) < 1e-6 ? e : (1 / a.k - 1 / cam.k) / (1 / a.k - 1 / b.k);
        cam.x = a.x + (b.x - a.x) * r; cam.y = a.y + (b.y - a.y) * r; if (t === 1) { mv = null; world.style.willChange = 'auto'; }
      }
      paint(n); if (mv || fxOn) raf = requestAnimationFrame(step);
    });
  }

  /* ---------- pictures ---------- */
  /** Sharp pieces of the photo for a close look (only the ones in sight, and only when the photo itself would be soft). */
  const pieces = new Map<string, HTMLImageElement>();
  function tiles(c: Cam) {
    if (v === 'home' || close()) return; const d = Math.min(devicePixelRatio || 1, 2); if (c.k * d < 1.25) return;
    const hw = VW() / 2 / c.k + 30, hh = geo.h / 2 / c.k + 30, z = v === 'guide' ? thingIn(room, guide?.q) : thing, qb = z?.q ?? z?.q2;
    const sets: [string, HTMLElement, Box | null][] = [[room, hi, null]]; if (OPEN[room] && qb) sets.push([`${room}-open`, hio, qb]);
    for (const [r, box, Q] of sets) for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
      const x = i * 418, y = j * 314, key = `${r}-${i}${j}`;
      if (pieces.has(key) || x > c.x + hw || x + 418 < c.x - hw || y > c.y + hh || y + 314 < c.y - hh) continue;
      if (Q && (!OPEN[room].includes(`${i}${j}`) || x > Q[2] || x + 420 < Q[0] || y > Q[3] || y + 316 < Q[1])) continue;
      const m = new Image(); m.alt = ''; m.draggable = false;
      m.style.cssText = `left:${x}px;top:${y}px;width:${Math.min(420, IW - x)}px;height:${Math.min(316, IH - y)}px;opacity:0`;
      m.onload = () => { m.style.opacity = '1'; }; m.onerror = () => { m.remove(); pieces.delete(key); };
      m.src = tilePicture(key); pieces.set(key, m); box.append(m);
    }
  }
  /** Phones get a lighter photo of the room; a close look adds sharp pieces. */
  const pic = (r: string, more = '') => more === '-b' ? roomPicture(r, '-b') : roomPicture(r + more, wide() ? '' : '-p');
  /** Waits for a picture, but not forever: on a poor connection the room opens and the picture comes in later. */
  const ready = (src: string) => Promise.race([(async () => { const m = new Image(); m.src = src; try { await m.decode(); } catch { /* shown when it comes */ } })(), new Promise((r) => setTimeout(r, 6000))]);
  /** Goes to a room. False: something newer was picked meanwhile. */
  async function enter(r: string, my: number): Promise<boolean> {
    if (r === room && roomOf(r)) { o.room(roomOf(r)!, null); return true; }
    o.room(null, r);
    try { await Promise.all([all(), ready(pic(r))]); } catch { if (my === turnNo) o.room(roomOf(room)!, null); return false; }
    if (my !== turnNo || gone.signal.aborted || !roomOf(r)) return false;
    if (!still) {
      const was = old.firstElementChild as HTMLImageElement; was.src = im.currentSrc || im.src; old.style.transform = world.style.transform; old.style.transition = 'none'; old.style.opacity = '1'; old.hidden = false;
      void old.offsetWidth; old.style.transition = ''; old.style.opacity = '0'; setTimeout(() => { old.hidden = true; }, 460);
    }
    pieces.forEach((m) => m.remove()); pieces.clear();
    im.removeAttribute('srcset'); im.src = pic(r); world.querySelectorAll<HTMLImageElement>('.hs-ml,.hs-mr').forEach((m) => { m.src = pic(r, m.classList.contains('bl') ? '-b' : ''); });
    op.style.clipPath = 'inset(100%)'; op.removeAttribute('src');
    room = r; hz = hp = null; mv = null; cam = clamp({ x: START[r] ?? 836, y: 470, k: base() * 1.04 });
    drawSpots(); o.room(roomOf(r)!, null); return true;
  }

  /* ---------- points of a room ---------- */
  /** On a small screen the whole room is in sight and the page itself puts the words on it (.hs-dots, plain links). */
  const want = () => { const on = v === 'home' && wide(); list.forEach((s) => { s.want = on; }); };
  type Spot = { z: Thing | null; to: Door | null; b: HTMLButtonElement; w: number; want: boolean; quiet: boolean };
  let list: Spot[] = []; let hov: Spot | null = null;
  function drawSpots() {
    hov = null; const R = roomOf(room)!;
    spots.innerHTML = (R.nav ?? []).map((n) => `<button type="button" class="hs-sp hs-door" data-room="${n.to}"><i></i><b>${esc(o.labels[`go-${n.to}`] ?? n.to)}</b></button>`).join('')
      + R.z.map((z) => `<button type="button" class="hs-sp${z.m ? '' : ' hs-quiet'}" data-thing="${z.id}"><i></i><b>${esc(z.n)}</b></button>`).join('');
    const bs = [...spots.children] as HTMLButtonElement[]; const n = R.nav?.length ?? 0;
    list = bs.map((b, i) => ({ b, z: i < n ? null : R.z[i - n], to: i < n ? R.nav![i] : null, w: 0, want: true, quiet: i >= n && !R.z[i - n].m }));
    list.find((s) => s.z?.m)?.b.classList.add('hs-pulse');
  }
  const at = (e: PointerEvent): Spot | null => {
    const x = (e.clientX - geo.l - VW() / 2) / cam.k + cam.x, y = (e.clientY - geo.t - geo.h / 2) / cam.k + cam.y, cz = close(); let hit: Spot | null = null, size = Infinity;
    for (const s of list) {
      if (cz ? s.z !== cz : thing && s.to) continue;
      for (const b of s.to ? s.to.b : thing === s.z ? [thingBox(s.z!)] : s.z!.b) { const a = (b[2] - b[0]) * (b[3] - b[1]); if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && a < size) { size = a; hit = s; } }
    }
    return hit;
  };

  /* ---------- one thing: its problems on the picture ---------- */
  let pinsFor = '';
  function drawPins() {
    const z = thing, key = z ? `${room}.${z.id}` : '';
    bk.hidden = !z; stu.classList.toggle('hs-near', Boolean(z));
    if (z) {
      const to = v === 'thing' ? o.labels[`go-${room}`] ?? '' : z.n;
      bk.innerHTML = `<i aria-hidden="true">←</i>${esc(o.text.back)}<span>${esc(to)}</span>`;
      bk.setAttribute('aria-label', `${o.text.back} · ${to}`);
    }
    if (key !== pinsFor && v !== 'guide') {
      pinsFor = key;
      pinsEl.innerHTML = z ? z.p.map((p, i) => `<button type="button" class="hs-pin${p.d ? ' u' : ''}" data-p="${i}" aria-controls="hs-match" aria-label="${esc(p.n)}" style="animation-delay:${still ? 0 : 0.35 + i * 0.04}s">${iconHtml(p.i, 22, i + 1)}<b>${esc(p.n)}</b></button>`).join('') : '';
    }
    pinsEl.classList.toggle('hs-solo', v === 'detail'); pinsEl.hidden = !problemView();
    markProblem();
  }
  function markProblem() {
    const selected = v === 'detail' ? prob : hp;
    stu.querySelectorAll<HTMLElement>('[data-p]').forEach((el) => {
      const on = Boolean(selected && thing?.p[Number(el.dataset.p)] === selected);
      el.classList.toggle('on', on); el.setAttribute('aria-expanded', String(on));
    });
  }

  /* ---------- what is open and what is drawn over the photo ---------- */
  let cuName = '';
  function drawClose() {
    const z = close(); if (!z) { cuEl.classList.remove('on'); return; }
    const c = z.cu!;
    if (cuName !== c.n) {
      cuName = c.n; cuEl.style.cssText = `left:${c.x}px;top:${c.y}px;width:${IW / c.a}px;height:${IH / c.a}px`;
      cuEl.innerHTML = `<img alt="" draggable="false" src="${PICS}cu/${c.n}.webp"><img alt="" draggable="false" class="c2">${Object.entries(c.v).map(([k, b]) => `<img alt="" draggable="false" class="vr" data-v="${k}" src="${PICS}cu/${c.n}-${k}.webp" style="left:${(b[0] / IW) * 100}%;top:${(b[1] / IH) * 100}%;width:${((b[2] - b[0]) / IW) * 100}%;height:${((b[3] - b[1]) / IH) * 100}%">`).join('')}`;
      const sharp = cuEl.children[1] as HTMLImageElement; sharp.onload = () => sharp.classList.add('on'); sharp.src = `${PICS}cu/${c.n}-2.webp`;
    }
    const p = v === 'thing' ? hp : prob, state = v === 'guide' ? guide!.cv ?? c.d : p?.cv ?? c.d;
    cuEl.querySelectorAll<HTMLElement>('.vr').forEach((m) => m.classList.toggle('on', m.dataset.v === state)); cuEl.classList.add('on');
  }
  const inClose = (z: Thing, h: string) => `<g transform="translate(${z.cu!.x} ${z.cu!.y}) scale(${1 / z.cu!.a})" style="--a:${z.cu!.a}">${h}</g>`;
  let drawn = '', tankOn = false;
  function scene() {
    drawClose(); const cz = close(), G = v === 'guide' ? guide : null;
    const z = G ? thingIn(room, G.q) : thing ?? hz, p = G ? null : v === 'thing' ? hp : prob, qb = z && OPEN[room] ? z.q : undefined;
    if (qb) {
      const c = `inset(${qb[1]}px ${IW - qb[2]}px ${IH - qb[3]}px ${qb[0]}px)`; op.style.clipPath = hio.style.clipPath = c;
      if (!op.getAttribute('src')) op.src = pic(room, '-open');
    }
    op.classList.toggle('on', Boolean(qb)); hio.classList.toggle('on', Boolean(qb) && Boolean(thing ?? G));
    // the toilet's open tank, seen from the room
    const tank = !G && z?.id === 'toilet' && room === 'bathroom';
    if (tank !== tankOn) { tankOn = tank; if (tank) tankSvg.firstElementChild!.innerHTML = overlay('tank', data.labels); tankSvg.classList.toggle('t', tank); }
    let h = '';
    if (G) { const n = G.ovs ? G.ovs[step] : G.ov; if (n) h = overlay(n, data.labels); if (h && G.cu) { const t = thingIn(G.r!, G.cu); if (t) h = inClose(t, h); } }
    else if (p?.ov) { h = overlay(p.ov, data.labels); if (cz) h = inClose(cz, h); }
    if (h !== drawn) { drawn = h; ovSvg.firstElementChild!.innerHTML = h; }
    macro();
  }
  let macName = '';
  function macro() {
    const n = (v === 'guide' && guide?.mac && MACRO[guide.mac] ? guide.mac : '') ?? ''; stu.classList.toggle('hs-macon', Boolean(n)); if (n === macName) return; macName = n;
    [...macEl.children].forEach((d) => { d.classList.remove('on'); setTimeout(() => d.remove(), 460); }); if (!n) return;
    const d = document.createElement('div'), late = Boolean(guide?.v); d.className = `hs-mc${late ? ' late' : ''}`; d.dataset.m = n;
    d.innerHTML = `<i style="background-image:url(${PICS}mac/${n}-b.webp)"></i><div><img alt="" draggable="false" src="${PICS}mac/${n}.webp"><svg viewBox="0 0 1024 1024" aria-hidden="true">${overlay(`m_${n}`, data.labels)}</svg></div>`;
    macEl.append(d); macroPlace(); const on = () => { void d.offsetWidth; d.classList.add('on'); }; d.querySelector('img')!.decode().then(on, on);
  }
  function macroPlace() {
    macEl.querySelectorAll<HTMLElement>('.hs-mc').forEach((d) => {
      const m = MACRO[d.dataset.m!], k = Math.max(geo.w / 1024, geo.h / 1024) * (m.z ?? 1), t = (n: number, z: number) => Math.min(0, Math.max(z - 1024 * k, n)), box = d.lastElementChild as HTMLElement;
      box.style.transform = `translate(${t(VW() / 2 - m.f[0] * k, geo.w)}px,${t(geo.h / 2 - m.f[1] * k, geo.h)}px) scale(${k})`; box.style.setProperty('--u', String(1 / k));
    });
  }

  /* ---------- the panel ---------- */
  const row = (attr: string, icon: string, text: string, no = 0) =>
    `<button type="button" class="hs-row${attr.includes('guide') ? ' g' : ''}" ${attr}>${iconHtml(icon, 18, no)}<b>${esc(text)}</b><i class="hs-go" aria-hidden="true">›</i></button>`;
  function paneHtml(): string {
    if (problemView() && thing) {
      const gd = thing.g ? data.guides.find((x) => x.id === thing!.g) : null;
      const groups = rowsOf(thing).map((g) => `${g.h ? `<h3>${esc(o.text[g.h])}</h3>` : ''}<div class="hs-list">${g.l.map(({ p, i }) => row(`data-p="${i}" aria-controls="hs-match"`, p.i, p.n, i + 1)).join('')}</div>`).join('');
      return `<div class="hs-head"><h2 tabindex="-1">${esc(thing.n)}</h2><button type="button" data-exit>${esc(o.labels[`all-${room}`] ?? o.text.close)} <span aria-hidden="true">×</span></button></div>
        <div class="hs-options">${groups}<div class="hs-list">${row('data-other', 'pen', o.text.other)}${gd ? row(`data-guide="${gd.id}"`, 'valve', gd.t) : ''}</div>${thing.na ? `<p class="hs-na">${esc(o.text.na)}</p>` : ''}</div>`;
    }
    if (v === 'other' && thing) return `<button type="button" class="hs-x" data-back aria-label="${esc(o.text.close)}">×</button><form class="hs-own"><h2 tabindex="-1">${esc(thing.n)}</h2><label for="hs-own-q">${esc(o.text.otherAsk)}</label><input id="hs-own-q" class="hs-q" type="text" maxlength="120" autocomplete="off" enterkeyhint="search" placeholder="${esc(o.text.otherHint)}"><button type="submit" class="hs-do">${esc(o.text.find)}</button></form>`;
    if (v === 'guide' && guide) {
      const G = guide;
      return `<button type="button" class="hs-x" data-back aria-label="${esc(o.text.close)}">×</button><h2 tabindex="-1">${esc(G.t)}</h2><ol class="hs-steps">${G.s.map((t, i) => `<li${G.vs && i === step ? ' class="on"' : ''}>${G.vs ? `<button type="button" data-step="${i}" aria-pressed="${i === step}">${esc(t)}</button>` : `<span>${esc(t)}</span>`}</li>`).join('')}</ol>${G.w ? `<p>${esc(G.w)}</p>` : ''}<button type="button" class="hs-do" data-back>${esc(o.text.done)}</button>${G.id !== 'main' && G.id !== 'breaker' && G.id !== 'bypass' ? `<button type="button" class="hs-alt" data-guide="main">${esc(o.text.mainValve)}</button>` : ''}`;
    }
    return '';
  }
  function draw(focus = true) {
    o.clarify?.(null);
    window.clearTimeout(pointing); preview.close(); more?.close();
    const h = paneHtml(), full = v !== 'home'; pane.innerHTML = h; pane.hidden = !h; pane.scrollTop = 0;
    pane.classList.toggle('hs-choices', problemView());
    if (problemView()) pane.append(preview.card);
    if (o.chooseIssue) {
      const options = problemView() && pane.querySelector('.hs-options');
      const slot = options ? document.createElement('div') : null;
      if (options && slot) options.prepend(slot);
      o.chooseIssue(slot);
    }
    side = wide() && full ? PANE : 0; stu.style.setProperty('--side', `${side}px`);
    drawPins(); frame(full); want(); scene();
    if (full) { stu.setAttribute('role', 'dialog'); stu.setAttribute('aria-modal', 'true'); stu.setAttribute('aria-label', v === 'guide' ? guide!.t : thing!.n); } else ['role', 'aria-modal', 'aria-label'].forEach((a) => stu.removeAttribute(a));
    if (focus && full) { const t = v === 'thing' && wide() ? bk : v === 'other' ? pane.querySelector<HTMLElement>('input')! : pane.querySelector<HTMLElement>('h2') ?? bk; t.focus({ preventScroll: true }); }
    paint(0);
  }

  /* ---------- moves ---------- */
  function home(focus = true) {
    turnNo++; const was = thing; fx(null); v = 'home'; thing = prob = null; guide = null; hz = hp = null; backTo = null; draw(false); wideView();
    // Back to the word that was tapped: on the picture, or in the list under it.
    if (focus && was) (list.find((s) => s.z?.id === was.id && !s.b.hidden)?.b ?? [...document.querySelectorAll<HTMLElement>(`.house [data-h="${room}.${was.id}"]`)].find((a) => a.offsetParent !== null))?.focus({ preventScroll: true });
  }
  function openThing(z: Thing) { fx(null); hz = hp = null; prob = null; guide = null; v = 'thing'; thing = z; draw(); zoom(thingBox(z), z); hint.classList.add('no'); }
  function openOther() { fx(null); hp = null; prob = null; guide = null; v = 'other'; draw(); zoom(thingBox(thing!), thing); }
  async function openGuide(id: string, my: number, how?: 'swap' | 'push') {
    if (!whole) {
      pane.querySelector('[data-guide-error]')?.remove();
      try { await all(); } catch {
        if (my !== turnNo || gone.signal.aborted) return;
        // A direct link already has the guide in the address. Keep the visible object as the retry point.
        if (!how) o.address(here(), null, 'swap');
        const note = document.createElement('div');
        note.dataset.guideError = ''; note.className = 'hs-alert'; note.setAttribute('role', 'alert');
        note.textContent = o.lang === 'ru' ? 'Не удалось загрузить инструкцию. Попробуйте ещё раз.'
          : o.lang === 'es' ? 'No se pudo cargar la guía. Inténtalo de nuevo.' : 'Could not load the guide. Please try again.';
        pane.querySelector('.hs-head')?.after(note);
        return;
      }
      if (my !== turnNo || gone.signal.aborted) return;
    }
    const G = data.guides.find((x) => x.id === id); if (!G) return;
    if (G.r && G.r !== room) { const from = room; if (!(await enter(G.r, my))) return; backTo ??= from; }
    // Only the winning tap gets a history entry, after the guide and its room have loaded.
    if (how) o.address(here(), id, how);
    fx(null); hp = null; guide = G; step = 0; v = 'guide'; draw(); guideView();
  }
  function guideView() { const G = guide!; if (G.vs || G.v) zoom(G.vs ? G.vs[step] : G.v!, null, true); }
  /** What the address says: a room's thing, a guide over it, or the whole room. */
  async function show(h: string | null, gid: string | null) {
    const my = ++turnNo, [r, id, pid] = (h ?? '').split('.');
    if (!id) { const to = r || o.first.id; if (to !== room && !(await enter(to, my))) return; return home(); }
    const from = thing && `${backTo ?? room}.${thing.id}` === `${r}.${id}`;
    if (!(gid && from) && !(await enter(r, my))) return;
    if (my !== turnNo || gone.signal.aborted) return;
    if (!from || !gid) {
      backTo = null; const z = thingIn(r, id); if (!z) return home();
      if (z !== thing || !problemView()) openThing(z);
      const i = !gid && pid ? z.p.findIndex((p) => p.id === pid) : -1;
      if (i !== -1) pickProblem(i, true);
      else if (!gid && (hp || prob)) clearProblem();
    }
    if (gid === 'other') openOther(); else if (gid) await openGuide(gid, my);
  }
  const here = () => (thing ? `${backTo ?? room}.${thing.id}` : null);
  const goThing = (z: Thing) => { turnNo++; o.address(`${room}.${z.id}`, null, thing ? 'swap' : 'push'); openThing(z); };
  const goBack = () => {
    if (v === 'home') return;
    o.address(v === 'thing' ? room : here(), null, 'back');
  };
  // Keep the problem list and its scroll offset mounted while the photo changes.
  let restoring = false;
  function clearProblem() {
    o.clarify?.(null);
    window.clearTimeout(pointing);
    const i = thing?.p.findIndex((p) => p === (prob ?? hp)) ?? -1, wasDetail = v === 'detail';
    hp = prob = null; v = 'thing'; preview.close(); fx(null); drawPins(); scene();
    if (wasDetail && thing) zoom(thingBox(thing), thing);
    const row = pane.querySelector<HTMLElement>(`[data-p="${i}"]`);
    restoring = true; (row ?? bk).focus({ preventScroll: true }); restoring = false;
    if (row) reveal(row);
  }
  function dismiss() {
    if (v === 'thing' && hp) clearProblem(); else goBack();
  }
  function reveal(row: HTMLElement) {
    const scroll = row.closest<HTMLElement>('.hs-options'); if (!scroll) return;
    const r = row.getBoundingClientRect(), box = scroll.getBoundingClientRect();
    if (r.top < box.top) scroll.scrollTop -= box.top - r.top + 4;
    else if (r.bottom > box.bottom) scroll.scrollTop += r.bottom - box.bottom + 4;
  }
  function peek(i: number) {
    const z = thing, p = z?.p[i]; if (!z || !p || !problemView()) return;
    window.clearTimeout(pointing);
    if (v === 'detail') {
      // Only deliberate keyboard focus can change a selection after the initial click.
      if (p === prob) return;
      prob = p; ask(z,p); o.address(`${room}.${z.id}.${p.id}`, null, 'swap');
      drawPins(); zoom(probBox(z, p), z, true);
    } else hp = p;
    markProblem(); scene(); fx(p.fx ?? null, z, p);
    preview.show(p, o.href(room, z, p));
  }
  function pickProblem(i: number, fromHistory = false) {
    const z = thing, p = z?.p[i]; if (!z || !p || !problemView()) return;
    pane.querySelector('[data-guide-error]')?.remove();
    window.clearTimeout(pointing); turnNo++;
    if (!fromHistory && prob !== p) o.address(`${room}.${z.id}.${p.id}`, null, v === 'detail' ? 'swap' : 'push');
    const zoomed = prob === p; hp = null; prob = p; v = 'detail';
    preview.show(p, o.href(room, z, p)); ask(z,p); drawPins(); scene();
    if (!zoomed) { zoom(probBox(z, p), z, true); fx(p.fx ?? null, z, p); }
    const row = pane.querySelector<HTMLElement>(`[data-p="${i}"]`); if (row) reveal(row);
  }
  function guideTap(id: string) { void openGuide(id, ++turnNo, v === 'guide' || v === 'detail' ? 'swap' : 'push'); }

  stu.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button,a'); if (!b || !stu.contains(b)) return; const d = b.dataset;
    if (b instanceof HTMLAnchorElement) return;
    if (b === bk || 'back' in d) goBack();
    else if ('exit' in d) o.address(backTo ?? room, null, 'exit');
    else if (b === al || b === ar) pan(b === al ? -1 : 1);
    else if (d.room) void enterRoom(d.room);
    else if (d.thing) { const z = thingIn(room, d.thing); if (z) goThing(z); }
    else if (d.p != null) {
      pickProblem(Number(d.p));
      if (!e.detail) preview.card.querySelector<HTMLElement>('.hs-dismiss')?.focus({ preventScroll: true });
    }
    else if (d.guide) guideTap(d.guide);
    else if (d.step != null) { step = Number(d.step); draw(false); pane.querySelector<HTMLElement>(`[data-step="${step}"]`)?.focus({ preventScroll: true }); guideView(); }
    else if ('other' in d && thing) { turnNo++; o.address(here(), 'other', v === 'detail' ? 'swap' : 'push'); openOther(); }
  }, sig);
  stu.addEventListener('submit', (e) => {
    if (v !== 'other') return;
    e.preventDefault(); const f = pane.querySelector<HTMLInputElement>('input'), t = f?.value.trim() ?? ''; if (!f || !thing) return;
    if (t.length < 2) f.focus(); else o.words(room, thing, t);
  }, sig);
  async function enterRoom(r: string) { const my = ++turnNo; if (v !== 'home') { thing = prob = null; guide = null; backTo = null; v = 'home'; } fx(null); if (await enter(r, my)) { draw(false); wideView(); o.address(r, null, 'swap'); } }

  /* ---------- drawing a frame ---------- */
  function paint(n: number) {
    const H = geo.h, R = VW(), big = wide(); world.style.transform = `translate(${sx(0)}px,${sy(0)}px) scale(${cam.k})`;
    if (!thing && v === 'home') {
      const placed: [number, number, number][] = [];
      for (const s of [...list].sort((a, b) => Number(a.quiet) - Number(b.quiet))) {
        const { b } = s, p = s.z ?? s.to!, x = sx(p.x), y0 = sy(p.y), top = big ? 40 : 26, y = y0 > -40 && y0 < top ? top : y0, tag = b.lastElementChild as HTMLElement;
        const ok = s.want && x > 14 && x < R - 14 && y > 16 && y < H - (big ? 30 : 10); b.hidden = !ok; if (!ok) continue;
        if (!s.quiet && !s.w) { tag.style.cssText = ''; s.w = b.offsetWidth || 140; }
        const w = s.quiet ? 28 : s.w, flip = s.quiet ? x > R - 190 : x + w - 22 > R - 10; b.style.flexDirection = flip ? 'row-reverse' : ''; b.style.transform = `translate(${flip && !s.quiet ? x - w + 44 : x}px,${y}px)`;
        if (s.quiet) { tag.style.cssText = flip ? 'position:absolute;right:40px' : 'position:absolute;left:46px'; continue; }
        const l = flip ? x - w + 22 : x - 18, hit = placed.some(([a, c, z]) => Math.abs(c - y) < 32 && l < a + z && a < l + w); tag.style.cssText = hit && s !== hov ? 'display:none' : ''; placed.push([l, y, hit ? 40 : w]);
      }
    } else {
      list.forEach((s) => { s.b.hidden = true; });
      if (thing && v !== 'guide') {
        const z = thing, bb = thingBox(z), c = z.p.length, cy = sy((bb[1] + bb[3]) / 2), lo = big ? 96 : 80, hiY = H - (big ? 84 : 28), gap = c > 1 ? Math.min(big ? 50 : 40, (hiY - lo) / (c - 1)) : 0, half = (gap * (c - 1)) / 2, c0 = Math.max(lo + half, Math.min(hiY - half, cy)), bw = bk.offsetWidth + 30;
        const at = z.p.map((p, i) => {
          const b = pinsEl.children[i] as HTMLElement | undefined, w = b?.offsetWidth || 150, m = p === prob && p.rat && v !== 'thing' ? p.rat : p.at;
          return { b, w, l: p.l, x: Math.max(24, Math.min(R - 24, sx(m ? m[0] : (bb[0] + bb[2]) / 2))), y: m ? Math.max(26, Math.min(H - 26, sy(m[1]))) : c0 + (i - (c - 1) / 2) * gap };
        });
        // A phone shows only the numbers: points that would cover each other (or lie under the way back) move a little apart.
        if (v === 'thing' && at.every((p) => p.w < 44)) for (let r = 0; r < 16; r++) at.forEach((p, i) => {
          if (p.y < 80 && p.x - 18 < bw) p.y = 80;
          at.slice(i + 1).forEach((q) => {
            const dx = q.x - p.x || 0.1, dy = q.y - p.y, d = Math.hypot(dx, dy), m = d < 35 ? (35 - d) / 2 / d : 0; if (!m) return;
            p.x = Math.max(20, p.x - dx * m); p.y = Math.max(22, p.y - dy * m); q.x = Math.min(R - 20, q.x + dx * m); q.y = Math.min(H - 22, q.y + dy * m);
          });
        });
        for (const { b, w, l, x, y } of at) {
          if (!b) continue; const fr = x + w <= R - 6, fl = x - w >= 4, left = l ? fl || (!fr && x > R - x) : !fr && (fl || x > R - x);
          b.classList.toggle('l', left); b.style.transform = `translate(${left ? Math.max(22, x - w + 36) : Math.min(x, Math.max(22, R - w + 12))}px,${y < 78 && (left ? x - w : x) < bw ? 80 : y}px)`;
        }
      }
    }
    const c = clamp(cam), hw = R / 2 / cam.k, no = v !== 'home'; al.hidden = no || c.x - hw < 45; ar.hidden = no || c.x + hw > IW - 45;
    fxDraw(n);
  }

  /* ---------- drops, sparks, cold, noise, smell ---------- */
  let fxOn: Problem['fx'] | null = null, fxT: Thing | null = null, fxP: Problem | null = null;
  function fx(k: Problem['fx'] | null, z: Thing | null = null, p: Problem | null = null) { if (!g) return; fxOn = k; fxT = z; fxP = p; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); if (k) tick(); }
  function fxDraw(n: number) {
    if (!g || !fxOn || !fxT) return; const d = cv.width / geo.w, t = still ? 0.35 : n / 1000, k = cam.k, u = Math.min(k, 2.6), pt = fxP?.at ?? [fxT.x, fxT.y], X = sx(pt[0]), Y = sy(pt[1]);
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, geo.w, geo.h); g.lineCap = 'butt';
    if (fxOn === 'water') {
      const p = fxP?.w ?? [pt[0], pt[1], pt[1] + 70], L = p[2] - p[1], far = L > 300, N = far ? 22 : 7, x0 = sx(p[0]), sp = far ? 46 : 0;
      for (let i = 0; i < N; i++) {
        const s = (t * (far ? 1.3 : 0.95) + (i / N) * (far ? 7.3 : 1)) % 1, x = x0 + (sp ? Math.sin(i * 5.1) * sp * k : 0), y = sy(p[1] + L * s * s), r = (far ? 2.2 : 2.1) * u * (0.85 + 0.25 * Math.sin(i));
        g.fillStyle = 'rgba(190,226,250,.95)'; g.strokeStyle = 'rgba(40,80,110,.5)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y - r * 3); g.quadraticCurveTo(x + r * 1.5, y, x, y + r); g.quadraticCurveTo(x - r * 1.5, y, x, y - r * 3); g.fill(); g.stroke();
      }
      const e = (t * 0.85) % 1; g.strokeStyle = `rgba(235,248,255,${0.85 * (1 - e)})`; g.lineWidth = 1.8; g.beginPath(); g.ellipse(x0, sy(p[2]), (6 + e * 24) * u * (sp ? 2 : 1), (2 + e * 6) * u * (sp ? 2 : 1), 0, 0, 7); g.stroke();
    } else if (fxOn === 'burst') {
      const f = fxP?.w ?? [pt[0], pt[1], pt[1] + 200], F = f[2] - f[1], T0 = 0.95; g.lineCap = 'round';
      for (let i = 0; i < 70; i++) {
        const a1 = Math.sin(i * 12.9) * 43758.5, r1 = a1 - Math.floor(a1), a2 = Math.sin(i * 78.2) * 12543.1, r2 = a2 - Math.floor(a2), e = ((t * 0.9 + r1) % 1) * T0, vx = (i % 4 ? -1 : 1) * (28 + r2 * 105), vy = -(20 + r1 * 70), a = (F - vy * T0) / (T0 * T0);
        const px = (s: number) => X + vx * s * k, py = (s: number) => Y + (vy * s + a * s * s) * k, e0 = Math.max(0, e - 0.035);
        g.strokeStyle = `rgba(${i % 3 ? '196,228,248' : '240,250,255'},${0.85 - (0.35 * e) / T0})`; g.lineWidth = (1.5 + r2 * 1.8) * Math.min(u, 2); g.beginPath(); g.moveTo(px(e0), py(e0)); g.lineTo(px(e), py(e)); g.stroke();
      }
    } else if (fxOn === 'spark') {
      for (let i = 0; i < 14; i++) { const s = (t * 1.4 + i * 0.37) % 1, a = i * 2.4; if (s > 0.7) continue; const r = (18 + s * 56) * Math.min(u, 1.8); g.strokeStyle = `rgba(255,${(205 - s * 90) | 0},70,${1 - s})`; g.lineWidth = 3; g.beginPath(); g.moveTo(X + Math.cos(a) * r, Y + Math.sin(a) * r); g.lineTo(X + Math.cos(a) * (r + 16), Y + Math.sin(a) * (r + 16) + s * 6); g.stroke(); }
    } else if (fxOn === 'cold') {
      g.lineWidth = 2.4; for (let i = 0; i < 10; i++) { const s = (t * 0.2 + i / 10) % 1, x = X + Math.sin(i * 2.7 + t * 0.5) * 130, y = Y - 120 + s * 250; g.strokeStyle = `rgba(225,241,255,${Math.sin(s * Math.PI)})`; for (let j = 0; j < 3; j++) { const a = (j * Math.PI) / 3 + t * 0.3; g.beginPath(); g.moveTo(x - Math.cos(a) * 9, y - Math.sin(a) * 9); g.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); g.stroke(); } }
    } else if (fxOn === 'sound') {
      for (let i = 0; i < 3; i++) { const s = (t * 0.9 + i / 3) % 1; g.strokeStyle = `rgba(255,240,215,${0.9 * (1 - s)})`; g.lineWidth = 4; for (const a of [0, Math.PI]) { g.beginPath(); g.arc(X, Y, 26 + s * 74, a - 0.55, a + 0.55); g.stroke(); } }
    } else for (let i = 0; i < 4; i++) { const s = (t * 0.28 + i / 4) % 1, x = X + (i - 1.5) * 26; g.strokeStyle = `rgba(200,196,96,${0.8 * Math.sin(s * Math.PI)})`; g.lineWidth = 4; g.beginPath(); for (let j = 0; j <= 14; j++) { const y = Y - 20 - s * 90 - j * 4; g[j ? 'lineTo' : 'moveTo'](x + Math.sin(j * 0.6 + t * 2 + i) * 8, y); } g.stroke(); }
  }

  /* ---------- mouse, finger, keys ---------- */
  let dr: { x: number; y: number; c: Cam; m: boolean } | null = null, wait = 0;
  const sync = () => { const r = stg.getBoundingClientRect(); geo.l = r.left; geo.t = r.top; };
  const hover = (z: Thing | null) => { clearTimeout(wait); if (z === hz) return; wait = window.setTimeout(() => { hz = z; scene(); }, z ? 130 : 200); };
  const announce = (label = '') => {
    if (o.clarify) stg.dispatchEvent(new window.CustomEvent('nf-room-target', { detail: label }));
  };
  stg.addEventListener('focusin', (event) => {
    if (v === 'home') announce((event.target as HTMLElement).closest<HTMLElement>('[data-thing],[data-h]')?.textContent ?? '');
  }, sig);
  stg.addEventListener('focusout', () => announce(), sig);
  stg.addEventListener('pointerdown', (e) => { if ((e.target as Element).closest('button,a') || e.button > 0) return; sync(); dr = { x: e.clientX, y: e.clientY, c: { ...cam }, m: false }; stg.setPointerCapture(e.pointerId); }, sig);
  stg.addEventListener('pointermove', (e) => {
    if (dr) {
      const dx = e.clientX - dr.x, dy = e.clientY - dr.y; if (!dr.m && Math.hypot(dx, dy) > 6) { dr.m = true; stg.classList.add('drag'); world.style.willChange = 'transform'; hint.classList.add('no'); }
      if (dr.m) { mv = null; cam = clamp({ k: cam.k, x: dr.c.x - dx / cam.k, y: dr.c.y - dy / cam.k }, thing ? over() : 0); paint(0); } return;
    }
    if (e.pointerType !== 'mouse' || v !== 'home') return; sync();
    const b = (e.target as Element).closest<HTMLElement>('.hs-sp'), s = b ? list.find((x) => x.b === b) ?? null : (e.target as Element).closest('button,a') ? null : at(e);
    if (s !== hov) { announce(s?.z?.n); hov?.b.classList.remove('hov'); hov = s; s?.b.classList.add('hov'); stg.classList.toggle('hot', Boolean(s)); if (s) hint.classList.add('no'); paint(0); }
    hover(s?.z && !BIG.test(s.z.id) ? s.z : null);
  }, sig);
  stg.addEventListener('pointerleave', () => { announce(); hov?.b.classList.remove('hov'); hov = null; if (v === 'home') hover(null); }, sig);
  const up = (e: PointerEvent) => {
    if (!dr) return; const moved = dr.m; dr = null; stg.classList.remove('drag'); world.style.willChange = 'auto'; if (moved) { tiles(cam); return; } if (e.type !== 'pointerup') return;
    if (v === 'detail') { goBack(); return; }
    const s = at(e); if (v === 'guide' || v === 'other') return;
    if (thing) { if (!s?.z || BIG.test(s.z.id)) goBack(); else if (s.z !== thing) goThing(s.z); } else if (s?.to) void enterRoom(s.to.to); else if (s?.z) goThing(s.z);
  };
  stg.addEventListener('pointerup', up, sig); stg.addEventListener('pointercancel', up, sig);
  stg.addEventListener('wheel', (e) => { if (v !== 'home' || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; e.preventDefault(); mv = null; cam = clamp({ ...cam, x: cam.x + e.deltaX / cam.k }); paint(0); }, { passive: false, signal: gone.signal });
  stu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && v !== 'home') { e.preventDefault(); dismiss(); }
    else if (e.target === stg && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); pan(e.key === 'ArrowLeft' ? -0.5 : 0.5); }
    else if (e.key === 'Tab' && v !== 'home') { // the whole screen is the picture: Tab goes round inside it
      const f = [...stu.querySelectorAll<HTMLElement>('button:not([hidden]),a[href],input')].filter((x) => x.offsetParent !== null || x === document.activeElement), i = f.indexOf(document.activeElement as HTMLElement);
      if (f.length && (e.shiftKey ? i <= 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  }, sig);
  // A short dwell avoids changing the preview as the pointer crosses a row on the way to the card.
  // Leaving a row never closes the card. Click and touch deliberately commit the zoom.
  const point = (e: PointerEvent) => {
    // Once clicked, walking across other rows to the CTA cannot switch the selected problem.
    if (e.pointerType !== 'mouse' || v !== 'thing' || e.buttons) return;
    window.clearTimeout(pointing);
    const b = (e.target as Element).closest<HTMLElement>('[data-p]');
    if (!b || preview.card.contains(document.activeElement)) return;
    pointing = window.setTimeout(() => peek(Number(b.dataset.p)), 170);
  };
  stu.addEventListener('pointerover', point, sig);
  stu.addEventListener('pointermove', point, sig);
  stu.addEventListener('pointerout', () => window.clearTimeout(pointing), sig);
  stu.addEventListener('focusin', (e) => {
    if (restoring) return;
    const b = (e.target as Element).closest<HTMLElement>('[data-p]');
    if (b && b.matches(':focus-visible')) peek(Number(b.dataset.p));
  }, sig);

  function resized() {
    const n = measure(); if (Math.abs(n.w - geo.w) < 1 && Math.abs(n.h - geo.h) < 1) return;
    side = wide() && v !== 'home' ? PANE : 0; stu.style.setProperty('--side', `${side}px`); geo = measure(); canvas(); want(); list.forEach((s) => { s.w = 0; }); mv = null; world.style.willChange = 'auto'; macroPlace();
    if (v === 'guide') guideView(); else if (thing) zoom(v === 'detail' && prob ? probBox(thing, prob) : thingBox(thing), thing, v === 'detail'); else cam = clamp({ x: cam.x, y: 470, k: base() });
    paint(0);
  }

  geo = measure(); canvas(); cam = clamp({ x: START[room] ?? 836, y: 470, k: base() }); drawSpots(); draw(false); stu.classList.add('hs-live');
  // A missing observer must not interrupt mounting after the picture's click handlers have been installed.
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resized);
  if (ro) ro.observe(stg); else window.addEventListener('resize', resized);
  void document.fonts?.ready.then(() => { if (gone.signal.aborted) return; list.forEach((s) => { s.w = 0; }); paint(0); });
  return {
    show: (h, gid) => { void show(h, gid); }, enter: (r) => { void enterRoom(r); },
    clearMore: () => more?.close(),
    destroy: () => { gone.abort(); preview.close(); more?.close(); window.clearTimeout(pointing); if (ro) ro.disconnect(); else window.removeEventListener('resize', resized); cancelAnimationFrame(raf); clearTimeout(wait); document.documentElement.classList.remove('hs-lock'); },
  };
}
