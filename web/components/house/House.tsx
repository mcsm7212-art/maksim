/* eslint-disable @next/next/no-img-element */
'use client';
import { createPortal } from 'react-dom';
import { guideEnabled } from '@/lib/guide-context';
import { GuideReview, ItemPrompt } from '@/components/guide/GuideReview';
import { RoomCompanion } from '@/components/guide/RoomCompanion';
import Link from 'next/link';
import { CITY_WORDS, fold } from '@/lib/areas';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { HouseApi, HouseText } from './engine';
import { rowsOf } from './rows';
import type { Guide, HouseData, Problem, Room, Thing } from './types';
import { roomPicture } from './pictures';
import './house.css';

/** One download of all rooms per language, kept for the whole visit. A failed one can be tried again. */
const cache: Record<string, Promise<HouseData> | undefined> = {};
const loadHouse = (lang: string) => (cache[lang] ??= fetch(`/api/house/${lang}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<HouseData>; }).catch((e) => { delete cache[lang]; throw e; }));

type Props = {
  lang: string; place?: string; /** the room drawn by the server: the kitchen, or the one in ?h= */ first: Room; /** the thing in ?h= */ open?: string;
  rooms: { id: string; n: string }[]; labels: Record<string, string>; guides: Guide[]; /** jobs no room shows: outside, the whole house */ more: { id: string; n: string; l: { id: string; n: string }[] }[];
  text: HouseText & { title: string; hint: string; picture: string; list: string; prev: string; next: string; /** nothing in the picture fits */ not: string };
};
/** The preview's explicit results link carries the exact problem. */
const listHref = (room: string, thing: Thing, p: Problem) => `/search?svc=${p.s}&h=${room}.${thing.id}.${p.id}`;

/** The picture and textual buttons open the same problems. Only the preview's results link
 * opens search. Before the engine loads a disclosure and a link offer a no-JS alternative. */
export default function House({ lang, place = '', first, open, rooms, labels, guides, more, text }: Props) {
  const router = useRouter();
  // The main search, room cards, other jobs and typed searches share one place in this tab.
  // Pass only a ZIP or a recognized city through the links, never the visitor's free text.
  const currentPlace = useRef(place);
  const [linkPlace, setLinkPlace] = useState(place);
  const getLoc = () => currentPlace.current;
  const placeQuery = linkPlace ? '&loc=' + encodeURIComponent(linkPlace) : '';
  const houseHref = (h: string) => `/?h=${h}${placeQuery}#house`;
  const view = lang === 'ru' ? 'Посмотреть мастеров' : lang === 'es' ? 'Ver profesionales' : 'View pros';
  const box = useRef<HTMLDivElement>(null); const api = useRef<HouseApi | null>(null);
  const [room, setRoom] = useState(first); const [busy, setBusy] = useState<string | null>(null);
  /** The moving part has loaded and opens things by itself. */ const [live, setLive] = useState(false);
  // Very big text (a setting of the phone): the words outgrow the small picture, so they stand under it instead.
  const dots = useRef<HTMLUListElement>(null); const [big, setBig] = useState(false);
  useEffect(() => {
    const look = () => { const b = dots.current?.querySelector('b'); if (b?.offsetHeight) setBig(b.offsetHeight > 31); };
    look(); window.addEventListener('resize', look); void document.fonts?.ready.then(look); return () => window.removeEventListener('resize', look);
  }, [room.id]);
  const [itemSlot, setItemSlot] = useState<HTMLElement | null>(null);
  const [question, setQuestion] = useState<{ key: string; svc: string; target: HTMLElement } | null>(null);
  const picked = open ? first.z.find((z) => z.id === open) : undefined;

  /** The address of the picture, on the page the visitor is on. */
  const at = (h: string | null, g: string | null) => { const u = new URL(window.location.href); u.hash = ''; for (const [k, v] of [['h', h], ['g', g], ['loc', getLoc()]] as const) { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); } return u.pathname + u.search; };
  useEffect(() => {
    let dead = false; const el = box.current; if (!el) return;
    const now = () => { const q = new URLSearchParams(window.location.search); return [q.get('h'), q.get('g')] as const; };
    const deep = () => Number((window.history.state as { nfHouse?: number } | null)?.nfHouse ?? 0);
    const path = window.location.pathname;
    const field = document.querySelector<HTMLInputElement>('.hero [name="loc"]');
    const syncAddress = () => {
      if (window.location.pathname !== path || (new URLSearchParams(window.location.search).get('loc') ?? '') === getLoc()) return;
      try { window.history.replaceState({ nfHouse: deep() }, '', at(...now()) + window.location.hash); } catch { /* old browser */ }
    };
    const selectPlace = (value: string) => {
      currentPlace.current = value === place || /^\d{5}$/.test(value) ? value : CITY_WORDS.find((c) => c.words === fold(value) || fold(c.name) === fold(value))?.name ?? '';
      setLinkPlace(getLoc());
    };
    const edit = () => {
      const previous = getLoc();
      selectPlace(field?.value.trim() ?? '');
      if (getLoc() !== previous) { syncAddress(); api.current?.clearMore(); }
    };
    const checked = (e: Event) => { selectPlace((e as CustomEvent<string>).detail); syncAddress(); };
    selectPlace(field?.value.trim() ?? place);
    window.addEventListener('nf-search-place', edit);
    window.addEventListener('nf-house-zip', checked);
    // The phone's Back closes the thing (or the guide over it), like any page.
    let exiting: string | null = null;
    const onPop = () => {
      if (window.location.pathname !== path) return;
      const [h, g] = now(), destination = exiting; exiting = null;
      // A visitor may have entered from a direct link to the object rather than a room.
      if (destination && (h !== destination || g)) {
        try { window.history.replaceState({ nfHouse: 0 }, '', at(destination, null)); } catch { /* picture only */ }
        api.current?.show(destination, null); return;
      }
      syncAddress(); api.current?.show(h, g);
    };
    void import('./engine').then(({ mountHouse }) => {
      if (dead) return;
      api.current = mountHouse(el, {
        first, lang, getLoc, labels, guides, text, load: () => loadHouse(lang),
        address: (h, g, how) => {
          try {
            // The room button skips sibling items. Native Back still retraces each selection.
            const toRoom = !!h && !h.includes('.') && !g;
            if ((how === 'exit' || (how === 'back' && toRoom)) && deep() > 0) { exiting = h; window.history.go(-deep()); return; }
            if (how === 'back' && deep() > 0) { window.history.back(); return; }
            if (how === 'push') window.history.pushState({ nfHouse: deep() + 1 }, '', at(h, g));
            else window.history.replaceState({ nfHouse: toRoom ? 0 : deep() }, '', at(h, g));
          } catch { /* an old browser: the picture works without the address */ }
          if (how === 'back' || how === 'exit') api.current?.show(h, g);
        },
        href: listHref,
        chooseIssue: guideEnabled ? setItemSlot : undefined,
        clarify: guideEnabled ? setQuestion : undefined,
        go: (url) => router.push(url),
        words: (r, z, q) => {
          const loc = getLoc();
          router.push(`/search?${new URLSearchParams({ q, ...(z.tr ? { trade: z.tr } : {}), h: `${r}.${z.id}`, ...(loc ? { loc } : {}) })}`);
        },
        room: (r, b) => { if (r) setRoom(r); setBusy(b); },
      });
      const [h, g] = now(); if (h) api.current.show(h, g); setLive(true);
      window.addEventListener('popstate', onPop);
    }).catch(() => { /* the links under the picture still work */ });
    return () => {
      dead = true;
      window.removeEventListener('nf-search-place', edit);
      window.removeEventListener('nf-house-zip', checked);
      window.removeEventListener('popstate', onPop);
      api.current?.destroy(); api.current = null;
    };
    // The picture is mounted once per language; the first room and the words come with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, place]);

  /** A tap on a word under the picture does the same as a tap on the picture; with a modifier key it is a normal link. */
  function tap(h: string) { return (e: React.MouseEvent) => {
    if (!api.current || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); const [r, z] = h.split('.');
    if (!z) { api.current.enter(r); return; }
    try { window.history.pushState({ nfHouse: Number((window.history.state as { nfHouse?: number } | null)?.nfHouse ?? 0) + 1 }, '', at(h, null)); } catch { /* old browser */ }
    api.current.show(h, null);
  }; }
  // A finger or the mouse on a word: the other rooms start loading before the tap lands.
  const warm = () => { void loadHouse(lang).catch(() => {}); };

  return (
    <section className={`house${big ? ' big' : ''}`} id="house" aria-labelledby="house-h">
      <div className="pad"><div className={guideEnabled ? 'in house-top nf-room-title' : 'in house-top'}>
        <h2 id="house-h">{text.title}</h2>
        {guideEnabled && <RoomCompanion lang={lang} rooms={rooms} place={linkPlace} select={tap} stage={live ? box.current?.querySelector<HTMLElement>('.hs-st') ?? null : null} />}
      </div></div>
      <div className="hs-hold"><div ref={box} className="hs-stu">
        <div className="hs-st" tabIndex={0} role="group" aria-label={text.picture}>
          <div className="hs-w" aria-hidden="true">
            <img className="hs-ml" alt="" draggable={false} src={roomPicture(first.id, '-s')} loading="lazy" /><img className="hs-mr" alt="" draggable={false} src={roomPicture(first.id, '-s')} loading="lazy" />
            <img className="hs-ml bl" alt="" draggable={false} src={roomPicture(first.id, '-b')} loading="lazy" /><img className="hs-mr bl" alt="" draggable={false} src={roomPicture(first.id, '-b')} loading="lazy" />
            <img className="hs-im" alt="" draggable={false} width={1672} height={941} src={roomPicture(first.id)} srcSet={`${roomPicture(first.id, '-p')} 1280w, ${roomPicture(first.id)} 1672w`} sizes="(max-width: 900px) 400px, 1672px" fetchPriority="high" />
            <div className="hs-hi" /><img className="hs-op" alt="" draggable={false} /><div className="hs-hio" />
            <svg className="hs-ov0" viewBox="0 0 1672 941"><g /></svg><div className="hs-cu" /><svg className="hs-ov" viewBox="0 0 1672 941"><g /></svg>
          </div>
          <div className="hs-w2" hidden aria-hidden="true"><img alt="" draggable={false} /></div>
          <div className="hs-mac" aria-hidden="true" /><div className="hs-veil" aria-hidden="true" /><canvas className="hs-fx" aria-hidden="true" />
          <button type="button" className="hs-bk" hidden />
          <div className="hs-spots" />
          {/* The small picture (phones): the whole room, every main thing with its word, each a link. */}
          <ul className="hs-dots" key={room.id} ref={dots} data-inpage>
            {room.z.map((z) => z.w && <li key={z.id} style={{ left: `${z.w.x}%`, top: `${z.w.y}%`, '--dx': z.w.dx, '--dy': z.w.dy, '--a': `${Math.atan2(z.w.dy, z.w.dx).toFixed(3)}rad`, '--len': Math.round(Math.hypot(z.w.dx, z.w.dy)) } as React.CSSProperties}>
              <a href={houseHref(`${room.id}.${z.id}`)} data-h={`${room.id}.${z.id}`} onClick={tap(`${room.id}.${z.id}`)} onPointerEnter={warm} onFocus={warm}><u /><i /><b>{z.w.n}</b></a></li>)}
          </ul>
          <p className="hs-hint" aria-hidden="true">{text.hint}</p><div className="hs-pins" />

          <button type="button" className="hs-prev" hidden aria-label={text.prev}>‹</button><button type="button" className="hs-next" hidden aria-label={text.next}>›</button>
        </div>
        <div className="hs-pane" hidden />
        {itemSlot && !question && createPortal(<ItemPrompt lang={lang}/>, itemSlot)}
        {question && createPortal(<GuideReview lang={lang} houseKey={question.key} svc={question.svc} inRoom />, question.target)}
      </div></div>
      <div className="pad hs-under"><div className="in">
        {/* Until the script is here (a slow phone, or none at all) a thing opens as a page: its rows in words, each a link to the list. */}
        {picked && !live && <div className="card hs-nojs"><a href={houseHref(first.id)}>← {text.back} · {first.n}</a><b>{picked.n}</b>{rowsOf(picked).map((g) => <div key={g.h ?? '-'}>{g.h && <span className="mu sm">{text[g.h]}</span>}<ul>{g.l.map(({ p }) => <li key={p.id}><details><summary>{p.n}</summary><a href={listHref(first.id, picked, p) + placeQuery}>{view} →</a></details></li>)}</ul></div>)}</div>}
        <nav className="hs-rooms" aria-label={text.list} data-inpage>
          {rooms.map((r) => (
            <a key={r.id} href={houseHref(r.id)} aria-current={room.id === r.id ? 'true' : undefined} aria-busy={busy === r.id || undefined} onClick={tap(r.id)} onPointerEnter={warm} onFocus={warm}>
              <img src={roomPicture(r.id, '-s')} alt="" width={240} height={135} loading="lazy" draggable={false} /><b>{r.n}</b>
            </a>))}
        </nav>
        {/* Wide screen: all things of the room. Phone: those that have no word on the picture ("m" is on it already). */}
        <div className="hs-more" data-inpage>
          <b className="hs-also">{labels[`also-${room.id}`]}</b>
          <ul className="hs-things" aria-label={room.n}>
            {room.z.map((z) => <li key={z.id} className={z.w ? 'm' : undefined}><a href={houseHref(`${room.id}.${z.id}`)} data-h={`${room.id}.${z.id}`} onClick={tap(`${room.id}.${z.id}`)}>{z.n}</a></li>)}
          </ul>
        </div>
        <div className="hs-out"><b>{text.not}</b>
          {more.map((m) => <details key={m.id} name="hs-out" data-more={m.id}>
            <summary>{m.n}</summary>
            <ul>{m.l.map((s) => <li key={s.id}>{live
              ? <button type="button" data-svc={s.id} aria-controls={`hs-match-${m.id}`} aria-expanded="false">{s.n}</button>
              : <details><summary>{s.n}</summary><Link href={`/search?svc=${s.id}&new=1${placeQuery}`} prefetch={false}>{view} →</Link></details>}</li>)}</ul>
            <div className="hs-inline hs-stu" hidden />
          </details>)}
        </div>
      </div></div>
    </section>
  );
}
