/* eslint-disable @next/next/no-img-element */
'use client';
import Link from 'next/link';
import { useState } from 'react';

export type Who = 'all' | 'co' | 'pro';
/** The filter of the results page behind each choice ("co" and "solo", lib/search-ui). */
const F: Record<Who, string> = { all: '', co: '&f=co', pro: '&f=solo' };

/**
 * "Straight to the best": the client knows whom they need (an electrician) and starts from companies, from independent
 * pros, or from everybody. Every tile is a plain link, so it works before the script has loaded (then for everybody).
 */
export default function TradeStart({ title, label, who, trades }: { title: string; label: string; who: Record<Who, string>; trades: { id: string; name: string; note?: string }[] }) {
  const [w, setW] = useState<Who>('all');
  return (
    <section className="tstart" aria-labelledby="tstart-h">
      <div className="tstart-top"><h2 id="tstart-h">{title}</h2>
        <div className="seg" role="group" aria-label={label}>
          {(['all', 'co', 'pro'] as const).map((k) => <button type="button" key={k} aria-pressed={w === k} onClick={() => setW(k)}>{who[k]}</button>)}
        </div>
      </div>
      <div className="tstart-row">
        {trades.map((x) => (
          <Link key={x.id} href={`/search?trade=${x.id}&new=1${F[w]}`} className="card tstart-t">
            <img className="ic3d" src={`/icons/3d/s/${x.id}-96.webp`} srcSet={`/icons/3d/s/${x.id}-96.webp 96w, /icons/3d/s/${x.id}-192.webp 192w`} sizes="48px" alt="" width={48} height={48} loading="lazy" />
            <span><b>{x.name}</b>{x.note && <small className="mu">{x.note}</small>}</span>
          </Link>))}
      </div>
    </section>
  );
}
