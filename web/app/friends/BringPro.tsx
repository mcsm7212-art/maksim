import ConfirmStep from '@/components/ConfirmStep';
import InviteShare from '@/components/InviteShare';
import { FORMS, nForm, type Lang, type T } from '@/lib/i18n-base';
import { qrSvg } from '@/lib/qr';
import { siteUrl } from '@/lib/site';
import { myProLink } from '@/lib/social';
import { newProLink } from './actions';

/** My own link (and its QR code) for a colleague who is not on the site yet: friends as soon as their profile is checked (0098). */
export default async function BringPro({ said, tr, lang }: { /** after "Make a new link": it is made, or could not be */ said?: 'link' | 'nolink'; tr: T; lang: Lang }) {
  const link = await myProLink(); if (!link) return null;
  const url = `${await siteUrl()}/join/by/${link.code}`;
  return (
    <div className="card fr-box" id="bring">
      <h2 className="fr-h">{tr('Invite a colleague')}</h2>
      <span className="mu sm">{tr('Your colleague is not on NovaFides yet? Send your link. When their profile is checked, you are friends right away.')}</span>
      <InviteShare url={url} title="NovaFides" text={tr('Join me on NovaFides: clients choose pros by name there. Open my link, make your profile, and we are friends on the site.')} />
      <details className="fr-qr"><summary className="sm">{tr('Show the QR code')}</summary><div>
        <span className="fr-qr-c" role="img" aria-label={tr('QR code of your link')} dangerouslySetInnerHTML={{ __html: await qrSvg(url) }} />
        <span className="mu xs">{tr('Your colleague points the phone camera at it.')}</span>
        <span className="mu xs fr-url">{url.replace(/^https?:\/\//, '')}</span></div></details>
      {link.came > 0 && <span className="sm">✓ {nForm(link.came, lang, FORMS.cameBy)}</span>}
      {said === 'nolink' && <span className="err xs" role="alert">{tr('Could not save. Try again.')}</span>}
      {said === 'link' && <span className="okmsg xs" role="status">✓ {tr('This is your new link. The old one and its QR code stopped working.')}</span>}
      <span className="mu xs"><ConfirmStep key={link.code} action={newProLink} fields={{}} label={tr('Make a new link')} ask={tr('Make a new link?')} note={tr('The old link and its QR code stop working. A colleague who used it and still waits for the check has to open the new one.')} yes={tr('Yes, make a new one')} className="linkbtn" /></span>
    </div>
  );
}
