/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import type { ReactNode } from 'react';

export type Who = 'all' | 'co' | 'solo';
const KINDS: Who[] = ['all', 'co', 'solo'];

/**
 * "Straight to the best": the client knows whom they need (an electrician) and starts from companies, from independent
 * pros, or from everybody. One tap on a trade opens its list. The switch is three radio buttons and every tile is a
 * plain link for each choice (globals.css shows the chosen set), so it all works before the script has loaded.
 */
export default function TradeStart({ title, label, who, trades, children }: { title: string; label: string; who: Record<Who, string>; trades: { id: string; name: string }[]; /** the urgent link beside the title */ children?: ReactNode }) {
  return (
    <section className="tstart" aria-labelledby="tstart-h">
      <div className="tstart-top"><h2 id="tstart-h">{title}</h2>{children}</div>
      <fieldset>
        <legend className="sr-only">{label}</legend>
        {KINDS.map((k) => <input key={k} type="radio" name="tstart" id={`ts-${k}`} className="sr-only" defaultChecked={k === 'all'} />)}
        <div className="seg">{KINDS.map((k) => <label key={k} htmlFor={`ts-${k}`}>{who[k]}</label>)}</div>
        {KINDS.map((k) => <div key={k} className={`tstart-row ts-${k}`}>
          {trades.map((x) => (
            <Link key={x.id} href={`/search?trade=${x.id}&new=1${k === 'all' ? '' : `&f=${k}`}`} prefetch={false} className="card tstart-t">
              <img className="ic3d" src={`/icons/3d/s/${x.id}-96.webp`} srcSet={`/icons/3d/s/${x.id}-96.webp 96w, /icons/3d/s/${x.id}-192.webp 192w`} sizes="48px" alt="" width={48} height={48} />
              <b>{x.name}</b>
            </Link>))}
        </div>)}
      </fieldset>
    </section>
  );
}
