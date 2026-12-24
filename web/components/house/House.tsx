/* eslint-disable @next/next/no-img-element */
'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HouseApi, HouseText } from './engine';
import type { Guide, HouseData, Problem, Room, Thing } from './types';
import './house.css';

const DIR = '/house/v1/img/';
/** One download of all rooms per language, kept for the whole visit. A failed one can be tried again. */
const cache: Record<string, Promise<HouseData> | undefined> = {};
const loadHouse = (lang: string) => (cache[lang] ??= fetch(`/api/house/${lang}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<HouseData>; }).catch((e) => { delete cache[lang]; throw e; }));

type Props = {
  lang: string; /** the room drawn by the server: the kitchen, or the one in ?h= */ first: Room; /** the thing in ?h= */ open?: string;
  rooms: { id: string; n: string }[]; labels: Record<string, string>; guides: Guide[];
  text: HouseText & { title: string; sub: string; hint: string; picture: string; list: string; prev: string; next: string; all: string };
};
/** Every problem is a link to its list of companies and pros. */
const listHref = (room: string, thing: Thing, p: Problem) => `/search?svc=${p.s}&h=${room}.${thing.id}.${p.id}`;

/**
 * The house picture on the home page: tap a thing, tap what is wrong with it, and the list of companies and pros for
 * that job opens at once. The same rooms and things stand under the picture in words, as plain links, so everything
 * works without the picture too (a slow phone, a screen reader, big text). The moving part (engine.ts) is a separate
 * download that does not hold up the page.
 */
export default function House({ lang, first, open, rooms, labels, guides, text }: Props) {
  const router = useRouter(); const box = useRef<HTMLDivElement>(null); const api = useRef<HouseApi | null>(null);
  const [room, setRoom] = useState(first); const [busy, setBusy] = useState<string | null>(null);
  const picked = open ? first.z.find((z) => z.id === open) : undefined;

  /** The address of the picture, on the page the visitor is on. */
  const at = (h: string | null, g: string | null) => { const u = new URL(window.location.href); u.hash = ''; for (const [k, v] of [['h', h], ['g', g]] as const) { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); } return u.pathname + u.search; };
  useEffect(() => {
    let dead = false; const el = box.current; if (!el) return;
    const now = () => { const q = new URLSearchParams(window.location.search); return [q.get('h'), q.get('g')] as const; };
    const deep = () => Number((window.history.state as { nfHouse?: number } | null)?.nfHouse ?? 0);
    // The phone's Back closes the thing (or the guide over it), like any page.
    const onPop = () => { const [h, g] = now(); api.current?.show(h, g); };
    void import('./engine').then(({ mountHouse }) => {
      if (dead) return;
      api.current = mountHouse(el, {
        first, labels, guides, text, load: () => loadHouse(lang),
        address: (h, g, how) => {
          try {
            if (how === 'back' && deep() > 0) { window.history.back(); return; }
            if (how === 'push') window.history.pushState({ nfHouse: deep() + 1 }, '', at(h, g)); else window.history.replaceState({ nfHouse: deep() }, '', at(h, g));
          } catch { /* an old browser: the picture works without the address */ }
          if (how === 'back') api.current?.show(h, g);
        },
        href: listHref,
        go: (url) => router.push(url),
        words: (r, z, q) => router.push(`/search?${new URLSearchParams({ q, ...(z.tr ? { trade: z.tr } : {}), h: `${r}.${z.id}` })}`),
        room: (r, b) => { if (r) setRoom(r); setBusy(b); },
      });
      const [h, g] = now(); if (h) api.current.show(h, g);
      window.addEventListener('popstate', onPop);
    }).catch(() => { /* the links under the picture still work */ });
    return () => { dead = true; window.removeEventListener('popstate', onPop); api.current?.destroy(); api.current = null; };
    // The picture is mounted once per language; the first room and the words come with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  /** A tap on a word under the picture does the same as a tap on the picture; with a modifier key it is a normal link. */
  const tap = useCallback((h: string) => (e: React.MouseEvent) => {
    if (!api.current || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); const [r, z] = h.split('.');
    if (!z) { api.current.enter(r); return; }
    try { window.history.pushState({ nfHouse: Number((window.history.state as { nfHouse?: number } | null)?.nfHouse ?? 0) + 1 }, '', at(h, null)); } catch { /* old browser */ }
    api.current.show(h, null);
  }, []);
  // A finger or the mouse on a word: the other rooms start loading before the tap lands.
  const warm = () => { void loadHouse(lang).catch(() => {}); };

  return (
    <section className="house" id="house" aria-labelledby="house-h">
      <div className="pad"><div className="in house-top"><h2 id="house-h">{text.title}</h2><p className="mu">{text.sub}</p></div></div>
      <div className="hs-hold"><div ref={box} className="hs-stu">
        <div className="hs-st" tabIndex={0} role="group" aria-label={text.picture}>
          <div className="hs-w" aria-hidden="true">
            <img className="hs-ml" alt="" draggable={false} src={`${DIR}${first.id}-s.webp`} loading="lazy" /><img className="hs-mr" alt="" draggable={false} src={`${DIR}${first.id}-s.webp`} loading="lazy" />
            <img className="hs-ml bl" alt="" draggable={false} src={`${DIR}${first.id}-b.webp`} loading="lazy" /><img className="hs-mr bl" alt="" draggable={false} src={`${DIR}${first.id}-b.webp`} loading="lazy" />
            <img className="hs-im" alt="" draggable={false} width={1672} height={941} src={`${DIR}${first.id}.webp`} srcSet={`${DIR}${first.id}-p.webp 1280w, ${DIR}${first.id}.webp 1672w`} sizes="(max-width: 900px) 400px, 1672px" fetchPriority="high" />
            <div className="hs-hi" /><img className="hs-op" alt="" draggable={false} /><div className="hs-hio" />
            <svg className="hs-ov0" viewBox="0 0 1672 941"><g /></svg><div className="hs-cu" /><svg className="hs-ov" viewBox="0 0 1672 941"><g /></svg>
          </div>
          <div className="hs-w2" hidden aria-hidden="true"><img alt="" draggable={false} /></div>
          <div className="hs-mac" aria-hidden="true" /><div className="hs-veil" aria-hidden="true" /><canvas className="hs-fx" aria-hidden="true" />
          <div className="hs-spots" /><p className="hs-hint" aria-hidden="true">{text.hint}</p><div className="hs-pins" />
          <button type="button" className="hs-bk" hidden />
          <button type="button" className="hs-prev" hidden aria-label={text.prev}>‹</button><button type="button" className="hs-next" hidden aria-label={text.next}>›</button>
        </div>
        <div className="hs-pane" hidden />
      </div></div>
      <div className="pad hs-under"><div className="in">
        <nav className="hs-rooms" aria-label={text.list}>
          {rooms.map((r) => (
            <a key={r.id} href={`/?h=${r.id}#house`} aria-current={room.id === r.id ? 'true' : undefined} aria-busy={busy === r.id || undefined} onClick={tap(r.id)} onPointerEnter={warm} onFocus={warm}>
              <img src={`${DIR}${r.id}-s.webp`} alt="" width={240} height={135} loading="lazy" draggable={false} /><b>{r.n}</b>
            </a>))}
        </nav>
        {/* Without the script a thing opens as a page: its problems in words, each a link to the list. */}
        {picked && <noscript><div className="card hs-nojs"><b>{picked.n}</b><span className="mu sm">{text.pick}</span><ul>{picked.p.map((p) => <li key={p.id}><a href={listHref(first.id, picked, p)}>{p.n}</a></li>)}</ul></div></noscript>}
        <ul className="hs-things" aria-label={room.n}>
          {room.z.map((z) => <li key={z.id}><a href={`/?h=${room.id}.${z.id}#house`} onClick={tap(`${room.id}.${z.id}`)}>{z.n}</a></li>)}
        </ul>
        <p className="hs-all"><a href="/services">{text.all} →</a></p>
      </div></div>
    </section>
  );
}
