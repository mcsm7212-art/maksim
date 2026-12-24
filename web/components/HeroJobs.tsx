import Link from 'next/link';

/** Under the name on a pro page: a few of the pro's jobs, so a new pro's page is useful from day one. */
/** `per`: what that price is for when it is not the whole job (" per hour"). */
/** `price`: only a price the pro set (the usual Bay Area price is nobody's offer); a job without one stands here with no
 *  number. `from`: a word before the price. `note`: one line under the jobs, such as the visit fee (said next to the
 *  first price a client sees). */
export default function HeroJobs({ title, jobs, from, note }: { title: string; from?: string; note?: string; jobs: { id: string; name: string; price?: number | null; per?: string; href?: string; own?: boolean }[] }) {
  if (!jobs.length) return null;
  const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
  return (
    <div className="herojobs">
      <small>{title}</small>
      {jobs.map((j) => {
        // `own`: a job the pro named in their own words (English), marked so for screen readers (AX-2).
        const body = <><span lang={j.own ? 'en' : undefined}>{j.name}</span>{j.price != null && <b>{from ? `${from} ` : ''}{usd(j.price)}{j.per && <small className="mu">{j.per}</small>}</b>}</>;
        const bare = j.price == null ? 'hj-bare' : '';
        return j.href ? <Link key={j.id} href={j.href} className={bare || undefined}>{body}<i aria-hidden>→</i></Link> : <span key={j.id} className={`hj ${bare}`.trim()}>{body}</span>;
      })}
      {note && <span className="hj-note">{note}</span>}
    </div>
  );
}
