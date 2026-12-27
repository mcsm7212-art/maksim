'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { registerCompany, updateCompany } from '../actions';

/** `status`: a page that was not approved sends a new license number with "Ask for another check" (components/AskCheck). */
export interface CompanyInitial { name: string; trade: string; license: string; city: string; since: number | null; warranty: number; about: string; accent: string; base: string; logo: string | null; status: string;
  /** what the site has saved, compared with the form on saving (lib/company-known) */ known: CompanyKnown }
import { companyFromForm, companySent, type CompanyKnown } from '@/lib/company-known';
import { uploadPhotos } from '@/lib/upload';
import { OTHER_NOW, SIGNED_OUT } from '@/lib/signed-out';
import FormDraft, { SavedMeanwhile } from '@/components/FormDraft';
import PageOf from '@/components/PageOf';
import { useT } from '@/components/I18n';
import { sendKeeping } from '@/lib/keep-form';
import { careful, LOST } from '@/lib/careful';
import { pacificParts } from '@/lib/time';
import Phrase from '@/components/Phrase';
import { unsent } from '@/lib/drafts';

const BASES = [['dark', 'Dark'], ['graphite', 'Graphite'], ['light', 'Light'], ['teal', 'Deep teal']] as const;
const BG: Record<string, string> = { dark: '#0C0C0E', graphite: '#1F2024', light: '#F4F1EC', teal: '#101C21' };

// Average color of the uploaded logo, ignoring near-white and near-black pixels.
async function logoColor(file: File): Promise<string | null> {
  const img = await createImageBitmap(file); const c = document.createElement('canvas'); c.width = c.height = 48;
  const ctx = c.getContext('2d'); if (!ctx) return null; ctx.drawImage(img, 0, 0, 48, 48);
  const d = ctx.getImageData(0, 0, 48, 48).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
    if (d[i + 3] < 128 || mx > 235 && mn > 220 || mx < 40 || mx - mn < 30) continue;
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
  }
  if (!n) return null;
  return '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('');
}

// The parts of the draft that components/FormDraft does not read from the fields: the trade (a list) and the logo.
const kept = (k: string) => { try { return unsent.getItem(k); } catch { return null; } };
const keep = (k: string, v: string | null) => { try { if (v) unsent.setItem(k, v); else unsent.removeItem(k); } catch { /* storage off */ } };

export default function CompanyForm({ uid, initial: I, named }: { /** whose page this is */ uid?: string; initial?: CompanyInitial; /** the trade the address names */ named?: Trade }) {
  const edit = Boolean(I); const tt = useT();
  const [state, action, pending] = useActionState(careful(edit ? updateCompany : registerCompany), undefined);
  // What this page last knew as saved (the hidden field `was`): what it opened with, then what a save sent, once it went through.
  const [known, setKnown] = useState(I?.known); const sent = useRef<CompanyKnown | null>(null);
  useEffect(() => { const k = sent.current; if (state?.saved && k) { sent.current = null; setKnown((c) => (c ? { ...c, ...k } : c)); } }, [state]);
  // No answer came to a press of the registration: the next one tells the server so (lib/lost pressedAgain) and what was sent then, and goes on with the company which that press has made, maybe:
  // only what was changed here since is written, and nothing that was corrected on another device meanwhile.
  const [lost, setLost] = useState<CompanyKnown | null>(null);
  useEffect(() => { const k = sent.current; if (!edit && k && state?.error === LOST) setLost((c) => companySent(c, k)); }, [state, edit]);
  const [accent, setAccent] = useState((I?.accent ?? '#2f7fe0').toLowerCase());
  const [base, setBase] = useState(I?.base ?? 'graphite');
  const [name, setName] = useState(I?.name ?? '');
  // Empty until the owner chooses it: only the team can change the trade later.
  const [trade, setTrade] = useState(I?.trade ?? named ?? '');
  // the logo: null as it was saved, '' taken away, else the new picture
  const [logo, setLogo] = useState<string | null>(null);
  const [logoErr, setLogoErr] = useState(''); const [busy, setBusy] = useState(false);
  const picture = logo ?? I?.logo ?? '';
  const formRef = useRef<HTMLFormElement>(null);
  const draft = edit ? 'company-edit' : 'company-new', KEY = `nf_draft_${draft}`;
  useEffect(() => {
    if (edit) for (const p of ['', '_photo', '_trade', '_at', '_went']) keep(`nf_draft_company-new${p}`, null); // registered: that draft is no longer needed
    else { const x = TRADE_KEYS.find((k) => k === kept(`${KEY}_trade`)); if (x) setTrade(x); }
    const l = kept(`${KEY}_photo`); if (l) setLogo(l === 'none' ? '' : l);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The color taken from the logo goes into the draft too: components/FormDraft hears only what is typed.
  useEffect(() => { formRef.current?.dispatchEvent(new Event('change')); }, [accent]);
  async function pickLogo(el: HTMLInputElement) {
    const f = el.files?.[0]; if (!f || busy) return;
    setLogoErr(''); setBusy(true);
    try {
      const c = await logoColor(f), url = (await uploadPhotos([f], 'logo'))[0];
      if (c) setAccent(c);
      if (url) { setLogo(url); keep(`${KEY}_photo`, url); }
    } catch (e) { const m = (e as Error).message; setLogoErr(m === OTHER_NOW || m === SIGNED_OUT ? m : 'The logo was not saved. Choose a JPG, PNG or WebP picture, check the connection and try again.'); }
    el.value = ''; setBusy(false);
  }
  return (
    <form ref={formRef} action={action} onSubmit={(e) => sendKeeping(e, (fd) => { sent.current = companyFromForm(fd); action(fd); })} inert={pending} className="list co-form">
      <PageOf uid={uid} />
      <SavedMeanwhile form={formRef} id={draft} photo={I?.logo} />
      {known && <input type="hidden" name="was" value={JSON.stringify(known)} />}
      {lost && <><input type="hidden" name="nf_again" value="1" /><input type="hidden" name="was" value={JSON.stringify(lost)} /></>}
      <div className="card formcard">
        <h2 className="h3" style={{ margin: 0 }}>{tt("Company")}</h2>
        <div className="row2">
          <label className="f">{tt("Company name")}<input className="inp" name="name" required minLength={3} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="f">{tt("Main trade")}<select className="inp" name="trade" required={!edit} value={trade} onChange={(e) => { setTrade(e.target.value); keep(`${KEY}_trade`, e.target.value); }} disabled={edit}>{!edit && <option value="" disabled>{tt('Choose the main trade')}</option>}{TRADE_KEYS.map((t) => <option key={t} value={t}>{tt(TRADES[t].name)}</option>)}</select></label>
          <label className="f">{tt("CSLB license #")}<input className="inp" name="license" inputMode="numeric" required={!edit} disabled={edit} defaultValue={I?.license} placeholder="1045872" /></label>
          <label className="f">{tt("City")}<input className="inp" name="city" maxLength={60} defaultValue={I?.city} placeholder="San Mateo" /></label>
          {/* the limits of the database (0103): not before 1850, not later than this year; 0 to 120 months */}
          <label className="f">{tt("In business since")}<input className="inp" name="since" defaultValue={I?.since ?? undefined} type="number" min={1850} max={pacificParts(new Date()).y} placeholder="2011" /></label>
          {/* a promise to clients: only what the owner writes, never a number of ours */}
          <label className="f">{tt("Labor warranty, months")}<input className="inp" name="warranty" type="number" min={0} max={120} defaultValue={I?.warranty || undefined} placeholder={tt('0 if none')} /></label>
        </div>
        {edit && <span className="mu xs">{tt(I?.status === 'suspended' ? 'Another license number goes with “Ask for another check” above. To change the trade, write to support@novafides.pro.'
          : 'The trade and the license change only after a new check. Write to support@novafides.pro.')}</span>}
        <label className="f">{tt("About the company")}<textarea className="inp" name="about" defaultValue={I?.about} maxLength={800} /></label>
      </div>
      <div className="card formcard">
        <h2 className="h3" style={{ margin: 0 }}>{tt("Brand")}</h2>
        <label className="f">{tt('Logo (we pick your brand color from it)')}
          <input className="inp" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => pickLogo(e.currentTarget)} /></label>
        <input type="hidden" name="logo_url" value={logo ?? ''} />
        {logo === '' && (I?.logo || lost?.logo) && <input type="hidden" name="logo_removed" value="1" />}
        {busy && <span className="mu xs" role="status">{tt('Uploading…')}</span>}
        {logoErr && <span className="err xs" role="alert">{tt(logoErr)}</span>}
        {picture && <span className="logo-now">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={picture} alt={tt('Your logo')} width={48} height={48} />
          <button type="button" className="linkbtn xs" onClick={() => { setLogo(''); setLogoErr(''); keep(`${KEY}_photo`, I?.logo ? 'none' : null); }}>{tt('Remove the logo')}</button></span>}
        <label className="f">{tt("Brand color")}<span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><input type="color" name="accent" value={accent} onChange={(e) => setAccent(e.target.value)} style={{ width: 52, height: 40, border: 0, background: 'none' }} /><span className="mu xs">{accent}</span></span></label>
        <div className="tbtn">{BASES.map(([v, l]) => <label key={v}><input type="radio" name="base" value={v} checked={base === v} onChange={() => setBase(v)} />{tt(l)}</label>)}</div>
        <span className="mu xs">{tt('Visitors with the dark theme see this background. With the light theme the page is always light.')}</span>
        <div className="preview" style={{ background: BG[base], padding: 18, color: base === 'light' ? '#17171A' : '#F3EDE7' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {picture ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={picture} alt="" width={48} height={48} style={{ borderRadius: 12, objectFit: 'cover', flex: 'none' }} />
              : <span className="cmono" style={{ background: accent, width: 48, height: 48, fontSize: 18, borderRadius: 12, flex: 'none' }}>{(name || tt('Your Company')).split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <b style={{ fontFamily: 'var(--fd)', fontSize: 20 }}>{name || tt('Your Company')}</b>
          </div>
          <div style={{ height: 3, width: 56, background: accent, borderRadius: 2, margin: '12px 0' }} />
          <span className="btn sm">{tt("Request a visit")}</span>
        </div>
        <span className="mu xs">{tt("License, rating, prices and the Book button keep the NovaFides look on every page so clients can trust them.")}</span>
      </div>
      {!edit && <label className="agree"><input type="checkbox" name="agree" required />
        <span><Phrase text={tt('I confirm I hold every license, permit and insurance my work requires, and I agree to the {terms} and the {privacy}. Prices, payment, contracts and warranty are between me and the client; NovaFides is not a party.')} parts={{ terms: <a href="/terms" target="_blank">{tt('Terms of Use')}</a>, privacy: <a href="/privacy" target="_blank">{tt('Privacy Policy')}</a> }} /></span></label>}
      <FormDraft form={formRef} id={draft} photo={I?.logo} done={state?.saved ? state : undefined} again={state?.error ? state : undefined} />
      {state?.error && <div className="err" role="alert">{tt(state.error)}</div>}
      {state?.saved && <div className="okmsg" role="status">{tt("Saved.")}</div>}
      {state?.saved && state.newer && <div className="note sm" role="status">{tt('Changed meanwhile in another tab or on another device: {list}. Those newer changes stay as they are, but this page still shows the older ones.', { list: state.newer.map((x) => tt(x)).join(', ') })} <button type="button" className="linkbtn" onClick={() => location.reload()}>{tt('Show what is saved now')}</button></div>}
      {state?.demo && <div className="note">{tt("Demo mode: nothing was saved. Connect the database to accept real sign-ups.")}</div>}
      <button className="btn" disabled={pending || busy}>{tt(busy ? 'Uploading…' : pending ? 'Saving…' : edit ? 'Save changes' : 'Register company')}</button>
      {!edit && <span className="mu xs">{tt('After NovaFides checks the license, you invite your technicians on the Team page.')}</span>}
    </form>
  );
}
