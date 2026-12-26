'use client';
import { useState, useTransition } from 'react';
import ConfirmStep from '@/components/ConfirmStep';
import FormError from '@/components/FormError';
import { useT } from '@/components/I18n';
import { contactOf, writePerson, type Contact } from './actions';

/** On the card of a pro or a company, and in the box on their page: a message to the person, and the email and the phone of their account.
 *  Those two come when the fold is opened, not with the page. `who`: the pro, or the owner of the company (`company`: the words are about it,
 *  so they lead to its page, also when the owner has a page of their own as a pro). */
export default function Reach({ who, name, company }: { who: string; name: string; company?: boolean }) {
  const t = useT(); const [got, setGot] = useState<Contact | null>(null); const [busy, start] = useTransition();
  const look = () => start(async () => setGot(await contactOf(who).catch(() => ({ error: 'The email and the phone did not come. Please try again.' }))));
  return (
    <div className="adm-person">
      <ConfirmStep act={writePerson} must fields={company ? { who, company: '1' } : { who }} label={t('Write to them')} who={name} className="btn ghost sm" ask={t('Write to {name}?', { name })}
        note={t(company ? 'The owner gets it as a note on the site, and by email unless they turned emails off. For example: “The license number does not match the name of your company. Please write to support@novafides.pro.”'
          : 'It comes as a note on the site, and by email unless this person turned emails off. For example: “Please write to support@novafides.pro to agree how you show your ID.”')}
        words={t('Your message (this person reads these words)')} yes={t('Send')} />
      <details className="rep-ask" onToggle={(e) => { if (e.currentTarget.open && !busy && (!got || got.error)) look(); }}>
        <summary className="btn ghost sm" aria-label={`${t('Email and phone')}: ${name}`}>{t('Email and phone')}</summary>
        <div className="chips sm" aria-live="polite" style={{ marginTop: 10 }}>
          {busy || !got ? <span className="mu">…</span> : got.error ? <><FormError error={got.error} className="err" /> <button type="button" className="linkbtn" onClick={look}>{t('Try again')}</button></> : <>
            {got.email && <a className="tap" href={`mailto:${got.email}`}>✉ {got.email}</a>}
            {got.phone ? <a className="tap" href={`tel:${got.phone.replace(/[^\d+]/g, '')}`}>📞 {got.phone}</a> : <span className="mu">{t('No phone number')}</span>}</>}
        </div>
      </details>
    </div>);
}
