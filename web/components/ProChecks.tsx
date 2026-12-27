import Link from 'next/link';
import type { Lang, T } from '@/lib/i18n-core';
import { getMe } from '@/lib/auth';
import { INSURANCE } from '@/lib/insurance';
import { licenseOf } from '@/lib/license-of';
import { minBars } from '@/lib/pro-price';
import { BY_HAND } from '@/lib/pro-start';
import { proReady } from '@/lib/pro-today';
import { dateLabel } from '@/lib/time';
import type { InsuranceKind } from '@/lib/types';
import CheckChip from './CheckChip';
import CopyLink from './CopyLink';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
export type FirstStep = { done: boolean; what: string; gives: string; href: string; open?: string };

/** The profile steps a new pro finishes, in order (Today names the first one not done yet). `jobs`: how many jobs clients can
 *  book (proReady). Links to other sites are not a step: a pro who has none is done too. */
export function firstSteps(row: Row, photos: number, jobs: number): FirstStep[] {
  return [
    { done: Boolean(row.photo_url), what: 'Your photo (full height, in work clothes)', gives: 'Clients see who will come.', href: '/account/profile' },
    { done: jobs > 0, what: 'Services and your prices', gives: 'Clients see your prices and can book a job.', href: '/account/profile' },
    { done: Boolean(row.service_polygon || row.base_lat != null), what: 'Service area on the map', gives: 'You show up in search for your area.', href: '/account/profile' },
    { done: photos > 0, what: 'Photos of your work', gives: 'Clients see your work; with a price on a photo they can ask for the same job in one tap.', href: '#work-photos', open: 'work-photos' },
    { done: Boolean(row.bio), what: 'Short intro (shown in search)', gives: 'Shown on your card in search.', href: '/account/profile' },
  ];
}

/**
 * The new pro's start, in three cards (each shows only while it is needed):
 *  1) "Your checks": each check with its state, who acts next and what is already open. No made-up waiting times. It stays
 *     until everything clients read about on the page is decided: the ID, the license, the insurance the pro says they have.
 *  2) "Finish your profile": n of N with a bar; every step says what it gives and links to where it is done.
 *  3) "Your first jobs": the link to share and a few habits that bring the first clients.
 */
export default async function ProChecks({ row, slug, photos, doneJobs, tr, lang, fold, team: teamName }: { row: Row | null; slug: string; photos: number; doneJobs: number; tr: T; lang: Lang; fold?: boolean;
  /** the company a technician works for: its own tips instead of a solo pro's */
  team?: string | null }) {
  // A profile that was not approved is hidden: the dashboard says so, and nothing here applies.
  const me = await getMe();
  if (!row || !me || row.status === 'suspended') return null;
  const { jobs, insurance, days } = await proReady(me.id);
  const pending = row.status === 'pending';
  const team = Boolean(row.company_id); // a technician works under the company's license
  const lic: string = row.license_status ?? 'none';
  const showLicense = !team && row.trade !== 'handyman';
  // an expired license shows here too, by its name (it used to read as "none" on the dashboard)
  const seen = insurance?.insured && insurance.insurance_kind ? INSURANCE[insurance.insurance_kind as InsuranceKind] : null; const claims = Boolean(!seen && insurance?.insurance_claimed);
  const showChecks = pending || !row.id_verified || claims || (showLicense && (lic === 'pending' || lic === 'expired'));
  // Without a license (or as a handyman) the $1,000 rule always stands on the dashboard; the checks card says it when it shows.
  const unlicensed = !team && (row.trade === 'handyman' || lic !== 'verified');
  const ruleInChecks = showChecks && showLicense && lic !== 'verified';
  const date = (d?: string | null) => (d ? ` · ${dateLabel(d, lang)}` : '');

  const steps = jobs == null ? [] : firstSteps(row, photos, jobs); // (not known just now: the card waits for the next look)
  const linked = Object.keys(row.ext_links ?? {}).length > 0;
  const done = steps.filter((s) => s.done).length;

  const head = <><b>{tr('Finish your profile')}: {tr('{a} of {b}', { a: done, b: steps.length })}</b>
    <span className="prog" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-valuetext={tr('{a} of {b} done', { a: done, b: steps.length })} aria-label={tr('Finish your profile')}><i style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></span></>;
  const list = <ul className="chk-steps">
    {steps.map((s) => <li key={s.what} className={s.done ? 'y' : 'w'}>
      {s.done ? <s className="mu"><span className="sr-only">{tr('Done')}: </span>{tr(s.what)}</s>
        : <>{s.open ? <CheckChip target={s.open} className="lnk">{tr(s.what)}</CheckChip> : <Link href={s.href}>{tr(s.what)}</Link>} <div className="mu xs">{tr(s.gives)}</div></>}
    </li>)}
    {!linked && <li className="n">{tr('If you have reviews on Yelp, Google or Thumbtack')}: <Link href="/account/work#links">{tr('add the links')}</Link> <div className="mu xs">{tr('Clients can read what people wrote about you elsewhere.')}</div></li>}
  </ul>;

  return <>
    {unlicensed && !ruleInChecks && <p className="note sm lic-rule" style={{ margin: '0 0 12px' }}>{tr(row.trade === 'handyman'
      ? 'Handyman work: jobs under $1,000 total (labor and materials), with no permit, working alone. Bigger jobs need a CSLB license.'
      : 'No CSLB license: you take jobs under $1,000 total (labor and materials), with no permit, working alone.')}
      {row.trade !== 'handyman' && <> <Link href="/account/profile#license">{tr('Add a license number')}</Link></>}</p>}
    {showChecks && <div className="card todo-card pro-checks" style={{ marginBottom: 12 }}>
      <b>{tr('Your checks')}</b> <span className="mu xs">{tr(BY_HAND)}</span>
      <ul className="chk-steps">
        <li className="y">{tr('Email: confirmed')}</li>
        <li className={row.id_verified ? 'y' : 'w'}>{row.id_verified ? <>{tr('ID: checked')}{date(row.id_checked_at)}</>
          // the administrator compares the ID with the photo of the page: without one nothing can be marked, so it is the first step
          : row.photo_url ? tr(row.id_changed_at ? 'ID: not checked now, because you changed your name or your photo after the check. NovaFides writes to you and says how to show it again.'
            : 'ID: not checked yet. NovaFides writes to you and says how to show it.')
            : <>{tr(row.id_changed_at ? 'ID: not checked now, because you changed your name or your photo after the check. First add your photo: the ID is compared with it. Then NovaFides writes to you and says how to show the ID again.'
              : 'ID: not checked yet. First add your photo: the ID is compared with it. Then NovaFides writes to you and says how to show the ID.')} <Link href="/account/profile#photo">{tr('Add your photo')}</Link></>}</li>
        {showLicense && (lic === 'verified'
          ? <li className="y">{tr('CSLB license #{n}: checked', { n: row.license_no ?? '' })}{date(row.license_checked_at)}</li>
          : lic === 'pending'
            ? <li className="w">{tr('CSLB license #{n}: not checked yet. Next step: NovaFides looks it up on cslb.ca.gov; the name on the license must match your ID. Until then: jobs under $1,000 without a permit.', { n: row.license_no ?? '' })}</li>
            : <li className="n">{tr(lic === 'expired' ? 'CSLB license: expired. Until it is renewed: jobs under $1,000 total (labor and materials), with no permit, working alone.' : 'No CSLB license: you take jobs under $1,000 total (labor and materials), with no permit, working alone.')} <Link href="/account/profile#license">{tr(lic === 'expired' ? 'Renew' : 'Add a license number')}</Link></li>)}
        {seen ? <li className="y">{tr('Insurance')}: {tr(seen.seen)}{date(insurance!.insurance_checked_at)}</li>
          : claims ? <li className="w">{tr('Insurance: you say you have it, clients do not see it yet. NovaFides writes to you and says how to show the paper.')}</li>
            : !team && <li className="n">{tr('Insurance: not stated. If you carry liability insurance, tick it in your profile.')} <Link href="/account/profile">{tr('Edit profile')}</Link></li>}
      </ul>
      {/* (nobody can book a job that no license allows, nor a pro without a working day: then only what is open is said) */}
      {pending && <p className="sm" style={{ margin: '0 0 4px' }}>{tr(minBars({ trade: row.trade, minJob: row.min_job, license: licenseOf(row).license }) || (days === 0 && row.accepting !== false) ? 'Already open to you: your page is in search with the label “New · not checked yet”.' : row.accepting === false
        ? 'Already open to you: your page is in search with the label “New · not checked yet”. New jobs are paused: turn them on at the top when you are ready.'
        : licenseOf(row).license ? 'Already open to you: your page is in search with the label “New · not checked yet”, and clients can book jobs and write to you.'
          : 'Already open to you: your page is in search with the label “New · not checked yet”, and clients can book jobs under $1,000 and write to you.')}</p>}
      {/* the one thing the pro can do while NovaFides checks: see the page clients see */}
      {pending && <Link className="sm" href={`/pro/${slug}`}>{tr('See your page as clients see it')} →</Link>}
    </div>}

    {done < steps.length && (fold
      ? <details className="card todo-card" style={{ marginBottom: 12 }}><summary className="todo-sum">{head}</summary>{list}</details>
      : <div className="card todo-card" style={{ marginBottom: 12 }}>{head}{list}</div>)}
    {team && teamName && doneJobs < 3 && <div className="card todo-card first-jobs" style={{ marginBottom: 12 }}>
      <b>{tr('Working for {company}', { company: teamName })}</b>
      <ul>
        <li>{tr('The office gives you visits: they show up here on Today and in Requests, and you get a notification.')}</li>
        <li>{tr('Open each new visit: the office sees that you saw it.')}</li>
        <li>{tr('Press “On my way” when you set off: the client and the office see when you arrive. Late? Press “Running late”: both are told.')}</li>
        <li>{tr('Can’t make it to a visit? Open it and tap “I can’t make it”: the office decides who goes.')}</li>
        <li>{tr('After each job, add 1 or 2 photos of it.')}</li>
      </ul>
    </div>}
    {!team && doneJobs < 3 && <div className="card todo-card first-jobs" style={{ marginBottom: 12 }}>
      <b>{tr('Your first jobs')}</b>
      <ul>
        <li>{tr('Send your page to past clients, friends and neighbors.')} <span className="chips"><CopyLink url={`/pro/${slug}`} label="Copy my page link" /></span></li>
        <li>{tr('Ask past clients to confirm a job you did for them: their reviews appear on your page as “Work outside NovaFides”.')} <Link href="/account/reviews#past">{tr('Get the link')}</Link></li>
        <li>{tr('Answer new requests quickly, the same day if you can, and keep email notices on so you do not miss one.')}</li>
        <li>{tr('After each job, add 1 or 2 photos of it with the price.')}</li>
      </ul>
    </div>}
  </>;
}
