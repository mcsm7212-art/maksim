'use client';
import { useEffect } from 'react';
import { TRADES, type Trade } from '@/lib/catalog';
import { colorWord } from '@/lib/colors';
import Figure from './Figure';
import HeroJobs from './HeroJobs';
import { useLang, useT } from './I18n';
import LicenseTag from './LicenseTag';
import { FORMS, nForm, yearsWord } from '@/lib/i18n-base';
import type { LicenseInfo } from '@/lib/license-of';

export type PreviewData = { /** what stands above the name on the real page */ marks: LicenseInfo & { unchecked: boolean; hideLicense?: boolean };
  /** public reviews the page has already */ reviews?: number; name: string; businessName?: string; trade: Trade; area: string; years: number; languages: string; bio: string; experience: string; skills: string[]; photo: string | null; figure: string | null; accent: string; customTrade?: string; jobs?: { id: string; name: string; price: number }[] };
const BIG: Record<Trade, string> = { plumbing: 'PLUMBING', electrical: 'ELECTRICAL', handyman: 'HANDYMAN', construction: 'CONSTRUCTION', other: '' };

/** "This is how clients will see your page": the top of the pro page built from what is typed in the form, before saving. */
export default function ProPreview({ d, onClose, onMirror, busy }: { d: PreviewData; onClose: () => void; onMirror?: () => void; busy?: boolean }) {
  const t = useT(); const lang = useLang();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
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
            <div className="ph3 phero2">
              <div style={{ minWidth: 0 }}>
                <h1 className="pname">{d.name || t('Your name')}</h1>
                {/* the same marks, in the same order, as at the top of the page (app/pro/[slug]) */}
                <div className="hchip htop">
                  {d.marks.unchecked && <span className="tchip unchk">{t('New · not checked yet')}</span>}
                  {!d.marks.hideLicense && <LicenseTag license={d.marks.license} state={d.marks.state} tr={t} className="tchip lic-tag" company={d.marks.company} plain />}
                </div>
                <span className="hrate">{d.reviews ? nForm(d.reviews, lang, FORMS.reviewsN) : t('No reviews yet')}</span>
                <span className="pco" style={{ ['--pl' as string]: Math.max(8, ...[d.businessName ? d.businessName.toUpperCase() : t('INDEPENDENT'), d.trade === 'other' ? d.customTrade || t(TRADES.other.name) : t(BIG[d.trade])].join(' ').split(/\s+/).map((w) => w.length)) + 1 }}>{d.businessName ? d.businessName.toUpperCase() : t('INDEPENDENT')}<br />{d.trade === 'other' ? (d.customTrade || t(TRADES.other.name)).toUpperCase() : t(BIG[d.trade])}<b>.</b></span>
                {d.area && <div className="locline">📍 {d.area} · San Francisco Bay Area</div>}
                <HeroJobs title={t('Starting prices')} jobs={d.jobs ?? []} />
              </div>
              <div className="figcol">
                <div className="lbl">{(d.trade === 'other' ? d.customTrade || t(TRADES.other.name) : t(TRADES[d.trade].name)).toUpperCase()} / {t(colorWord(d.accent))}</div>
                <Figure name={d.name || t('You')} accent={d.accent} photo={d.photo} figure={d.figure} big />
              </div>
            </div>
            <div className="kp3" style={{ marginTop: 10, gridTemplateColumns: `repeat(${(d.reviews ? 0 : 1) + (d.years > 0 ? 1 : 0) || 1},minmax(0,1fr))` }}>
              {!d.reviews && <div><span className="num" style={{ fontSize: 'clamp(20px,4.4vw,30px)' }}>{t('New to NovaFides')}</span><small>{t('No reviews yet')}</small></div>}
              {d.years > 0 && <div><span className="num">{d.years}</span><small>{yearsWord(d.years, lang)}<br />{t('reported by the pro')}</small></div>}
            </div>
            {d.languages && <div className="tchips"><span className="tchip" lang="en">{d.languages}</span></div>}
            {(d.bio || d.experience) && <div className="blk"><h2>{t('About {name}', { name: (d.name || '').split(' ')[0] || t('Your name') })}</h2>
              {d.bio && <p style={{ margin: '0 0 10px' }}>{d.bio}</p>}{d.experience && <p className="mu" style={{ margin: 0 }}>{d.experience}</p>}</div>}
            {skills.length > 0 && <div className="blk"><h2>{t('Skills')}</h2><div className="tags" lang="en">{skills.map((s) => <span key={s}>{s}</span>)}</div></div>}
          </div></div>
        </div>
        {!d.figure && <p className="mu xs" style={{ margin: '10px 4px 0' }}>{t('Tip: add a full-height photo, and your page shows you standing in the glow of your clothes colour.')}</p>}
      </div>
    </div>
  );
}
