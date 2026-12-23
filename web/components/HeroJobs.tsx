import Link from 'next/link';

/** Under the name on a pro page: a few jobs with prices, so a new pro's page is useful from day one. */
/** `est`: the usual Bay Area price (the pro set none), said with `typical` so it never reads as the pro's own price.
 *  `note`: one line under the prices, such as the visit fee (said next to the first price a client sees). */
export default function HeroJobs({ title, jobs, from, typical, note }: { title: string; from: string; typical?: string; note?: string; jobs: { id: string; name: string; price: number; est?: boolean; href?: string }[] }) {
  if (!jobs.length) return null;
  const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
  return (
    <div className="herojobs">
      <small>{title}</small>
      {jobs.map((j) => {
        const body = <><span>{j.name}</span><b>{from} {usd(j.price)}{j.est && typical && <small className="mu">{typical}</small>}</b></>;
        return j.href ? <Link key={j.id} href={j.href}>{body}<i aria-hidden>→</i></Link> : <span key={j.id} className="hj">{body}</span>;
      })}
      {note && <span className="hj-note">{note}</span>}
    </div>
  );
}
