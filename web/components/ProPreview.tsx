'use client';
import { useEffect } from 'react';
import { tradeLabel, usd, type Trade } from '@/lib/catalog';
import { colorWord } from '@/lib/colors';
import { callName, tradeLine } from '@/lib/display-name';
import Figure from './Figure';
import HeroJobs from './HeroJobs';
import { useLang, useT } from './I18n';
import Icon from './Icon';
import LicenseTag from './LicenseTag';
import { FORMS, nForm, yearsWord } from '@/lib/i18n-base';
import type { LicenseInfo } from '@/lib/license-of';
import { JOBS_COUNTER_MIN } from '@/lib/levels';
import { atLeast } from '@/lib/pro-price';

export type PreviewData = { /** what stands above the name on the real page */ marks: LicenseInfo & { unchecked: boolean; hideLicense?: boolean };
  /** public reviews the page has already */ reviews?: number; name: string; businessName?: string; /** a technician's company: its name, '' while clients cannot see it yet */ company?: string; trade: Trade; area: string; years: number; languages: string; bio: string; experience: string; skills: string[]; photo: string | null; figure: string | null; accent: string; customTrade?: string; /** the pro's smallest job ("My terms for clients"), when they set one */ minJob?: number | null; /** their visit fee; null: not set */ tripFee?: number | null; /** jobs finished here */ jobsDone?: number; jobs?: { id: string; name: string; price: number | null; per?: string; own?: boolean; done?: number }[] };

/** "This is how clients will see your page": the top of the pro page built from what is typed in the form, before saving:
 *  the same marks, words, jobs and places as in app/pro/[slug]. */
export default function ProPreview({ d, onClose, onMirror, busy }: { d: PreviewData; onClose: () => void; onMirror?: () => void; busy?: boolean }) {
  const t = useT(); const lang = useLang();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  const first = callName(d.name) || t('Your name');
  const tl = tradeLine({ ...d, company: d.company ? { name: d.company } : null, inCompany: d.company != null });
  const line = (d.businessName ? tl.key : t(tl.key, tl.vars)).toUpperCase(), role = tl.role ? t(tl.role).toUpperCase() : '';
  // The prices as the page will show them: never under the pro's smallest job, and then the line under the jobs says why.
  const jobs = (d.jobs ?? []).map((j) => ({ ...j, set: j.price, price: atLeast(d, j.price, j.own ? null : j.id) })), ask = jobs.every((j) => j.price == null);
  const min = d.minJob && (ask || jobs.some((j) => j.price !== j.set || (j.per && d.minJob! > (j.price ?? 0)))) ? t('Takes jobs from {sum}', { sum: usd(d.minJob) }) : null;
  const fee = d.tripFee == null ? t('Visit fee: not set. Ask before the visit.') : d.tripFee > 0 ? t('Visit fee {fee}, credited if you hire.', { fee: usd(d.tripFee) }) : t('No visit fee.');
  const popular = (d.jobsDone ?? 0) >= JOBS_COUNTER_MIN && jobs.every((j) => (j.done ?? 0) > 0);
  const skills = d.skills; // one tag per skill, all of them, like on the page (the form decides the list)
  return (
    <div className="pv" role="dialog" aria-modal="true" aria-label={t('Preview of your page')} onClick={onClose}>
      <div className="pv-box" onClick={(e) => e.stopPropagation()}>
        <div className="pv-top">
          <b>👁 {t('This is how clients will see your page')}</b>
          <span className="chips">
            {onMirror && (d.figure || d.photo) && <button type="button" className="btn ghost sm" onClick={onMirror} disabled={busy}>⇋ {t('Mirror')}</button>}
            <button type="button" className="btn sm" onClick={onClose}>{t('Back to editing')}</button>
          </span>
        </div>
        <div className={`themed ${document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}`} style={{ ['--acc' as string]: d.accent, borderRadius: 16, overflow: 'hidden' }}>
          <div className="pad"><div className="in" style={{ paddingBottom: 20 }}>
            <div className="ph3 phero2 pf-hero">
              <div style={{ minWidth: 0 }}>
                <h1 className="pname">{d.name || t('Your name')}</h1>
                <div className="hchip htop">
                  {d.marks.unchecked && <span className="tchip unchk">{t('New · not checked yet')}</span>}
                  {!d.marks.hideLicense && <LicenseTag license={d.marks.license} state={d.marks.state} tr={t} className="tchip lic-tag" company={d.marks.company} plain />}
                </div>
                <span className="hrate">{d.reviews ? nForm(d.reviews, lang, FORMS.reviewsN) : t('No reviews yet')}</span>
                <span className="pco" style={{ ['--pl' as string]: Math.max(8, ...`${line} ${role}`.split(/\s+/).map((w) => w.length)) + 1 }}>{line}{role && <><br />{role}</>}<b>.</b></span>
                {d.area && <div className="locline"><Icon name="pin" size={18} /> {d.area} · {t('San Francisco Bay Area')}</div>}
              </div>
              <div className="pf-details"><HeroJobs title={popular ? t('Popular jobs') : ask ? t('What {name} does', { name: first }) : t('Starting prices')} note={[ask && t('Price on request'), min, fee].filter(Boolean).join(' · ')} jobs={jobs} /></div>
              <div className="figcol">
                <div className="lbl">{t(tradeLabel(d)).toUpperCase()} / {t(colorWord(d.accent))}</div>
                <Figure name={d.name || t('You')} accent={d.accent} photo={d.photo} figure={d.figure} big />
              </div>
            </div>
            <div className="kp3" style={{ marginTop: 10, gridTemplateColumns: `repeat(${(d.reviews ? 0 : 1) + (d.years > 0 ? 1 : 0) || 1},minmax(0,1fr))` }}>
              {!d.reviews && <div><span className="num" style={{ fontSize: 'clamp(20px,4.4vw,30px)' }}>{t('New to NovaFides')}</span><small>{t('No reviews yet')}</small></div>}
              {d.years > 0 && <div><span className="num">{d.years}</span><small>{yearsWord(d.years, lang)}<br />{t('reported by the pro')}</small></div>}
            </div>
            {d.languages && <div className="tchips"><span className="tchip" lang="en">{d.languages}</span></div>}
            {(d.bio || d.experience) && <div className="blk"><h2>{t('About {name}', { name: first })}</h2>
              {d.bio && <p style={{ margin: '0 0 10px' }}>{d.bio}</p>}{d.experience && <p className="mu" style={{ margin: 0 }}>{d.experience}</p>}</div>}
            {skills.length > 0 && <div className="blk"><h2>{t('Skills')}</h2><div className="tags" lang="en">{skills.map((s) => <span key={s}>{s}</span>)}</div></div>}
          </div></div>
        </div>
        {!d.figure && <p className="mu xs" style={{ margin: '10px 4px 0' }}>{t('Tip: add a full-height photo, and your page shows you standing in the glow of your clothes color.')}</p>}
      </div>
    </div>
  );
}
