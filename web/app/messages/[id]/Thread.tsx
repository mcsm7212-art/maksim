/* eslint-disable @next/next/no-img-element */
'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { uploadChatPhotos } from '@/lib/upload';
import { DEAL_WHY, SCAM_TIP, reviewDeal, scamText } from '@/lib/text-rules';
import Icon from '@/components/Icon';
import LicenseNote, { type NotePro } from '@/components/LicenseNote';
import FormError from '@/components/FormError';
import { useLang, useT } from '@/components/I18n';
import { LOST } from '@/lib/lost';
import { hasSignal } from '@/lib/signal';
import { OTHER_NOW, SIGNED_OUT } from '@/lib/signed-out';
import { sendMessage } from '../actions';
import { sentAt } from '@/lib/time';
import QuoteCard, { type QuoteView } from '@/components/QuoteCard';
import { unsent } from '@/lib/drafts';
import Spoken from '@/components/Spoken';

// Links to NovaFides pages (a pro sent by a friend) open here; any other text stays plain.
const SITE_LINK = /(https:\/\/(?:www\.)?novafides\.pro(?:\/[^\s]*)?)(?=\s|$)/g;
function Linked({ text }: { text: string }) {
  const parts = text.split(SITE_LINK);
  return <>{parts.map((x, i) => i % 2 ? <a key={i} href={x.replace(/^https:\/\/(www\.)?novafides\.pro/, '') || '/'} className="chat-link">{x.replace(/^https:\/\//, '')}</a> : x)}</>;
}
const linked = (text: string) => <Linked text={text} />;
const CONTACT = /(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?:\/\/|www\.)/i;
// The database does not count NovaFides links as contact details (0061), so the safety note leaves them out too.
const OWN_LINK = /https:\/\/(www\.)?novafides\.pro(\/\S*)?(?=\s|$)/gi;
const hasContact = (s: string) => CONTACT.test(s.replace(OWN_LINK, ''));
// A photo the person attached: a private chat photo ("/chat-photo/…") or an older public link.
const okPhoto = (u: unknown): u is string => typeof u === 'string' && (u.startsWith('/chat-photo/') || u.startsWith('http'));
const MAX_PHOTOS = 6, MAX_LETTERS = 4000;
type Msg = { id: number; body: string; photo: string | null; mine: boolean; /** on the reader's side of the chat: their own, or of a colleague from the same office */ ours: boolean; at: string; flagged: boolean; who: string; auto?: boolean; scam?: boolean;
  /** the phone of a call-back request, for the one who calls */ call?: { tel: string; text: string } | null };

// The unsent message of one chat and one account, kept in this browser. `sending` marks a message on its way: if the page
// is left or reloaded before the answer, the next visit checks whether it arrived before offering the text again.
type Sent = { text: string; photos: string[]; at: number; /** the newest message of the chat when Send was pressed */ last?: number };
type Draft = { text?: string; photos?: string[]; sending?: Sent };
const asDraft = (v: string | null): Draft | null => { try { return JSON.parse(v || 'null') as Draft | null; } catch { return null; } };
const readDraft = (k: string): Draft | null => { try { return asDraft(unsent.getItem(k)); } catch { return null; } };
const saveDraft = (k: string, d: Draft) => {
  try { if ((d.text ?? '').trim() || d.photos?.length) unsent.setItem(k, JSON.stringify(d)); else unsent.removeItem(k); } catch { /* storage full or off */ }
};
// What is left of the text once `sent` went out: words typed after pressing Send stay; a text changed in the middle stays whole.
const restOf = (cur: string, sent: string) => (!sent.trim() ? cur : cur === sent ? '' : cur.startsWith(sent) ? cur.slice(sent.length).trimStart() : cur);
/** Did it arrive? A message of mine with the same words or photo that was not there when Send was pressed. (A draft of an older version of this
 *  page does not know `last`: not older than the send minus a few minutes for a clock that is off.) */
const arrived = (all: Msg[], s: Sent) => all.some((m) => m.mine && (s.last === undefined ? Date.parse(m.at) >= s.at - 300000 : m.id > s.last) && ((s.text.trim() && m.body.trim() === s.text.trim()) || (m.photo && s.photos.includes(m.photo))));
const afterSend = (d: Draft, s: Sent): Draft => ({ text: restOf(d.text ?? '', s.text), photos: (d.photos ?? []).filter((u) => !s.photos.includes(u)) });

/** Send: off while the message is on its way (one tap, one message), and a tap on it keeps the cursor, and a phone's
 *  keyboard, in the message box. */
function SendButton({ off, label, busyLabel }: { off: boolean; label: string; busyLabel: string }) {
  const { pending } = useFormStatus();
  return <button className="btn" disabled={off || pending} onMouseDown={(e) => e.preventDefault()}>{pending ? busyLabel : label}</button>;
}

export default function Thread({ id, title, me, messages, booked, quotes = [], role = 'client', mine = true, business = false, empty, notes, shut, quoteForm, snippets = [], askName = false, today, prefill, notePro, asked }: { id: string; title: string; me: string; messages: Msg[]; booked: boolean; quotes?: QuoteView[]; role?: 'client' | 'pro'; /** the reader wrote the quotes (an administrator only reads them) */ mine?: boolean; business?: boolean; /** what to write here, for a chat without a word */ empty: string; /** beside the message box: what was just sent, what to know before writing */ notes?: React.ReactNode;
  /** nothing can be written here now: why, in place of the message box and the quote form */ shut?: React.ReactNode; quoteForm?: React.ReactNode; askName?: boolean; snippets?: string[]; today?: string; prefill?: string;
  /** For a client: the public facts of a pro without a contractor license (else null), for the note over the message box. */ notePro?: NotePro | null;
  /** The client's newest message that asks for a job this pro may not take without a license, and that job. */ asked?: { id: number; svc: string; job: string } | null }) {
  const router = useRouter(); const t = useT(); const lang = useLang();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<{ url: string; preview: string }[]>([]);
  // An unsent message (text and attached photos) is kept in this browser for this chat and this account: it comes back after
  // opening another page or a reload, and is forgotten once sent (navigation review: chat text was lost on leaving the page).
  // It is written on every change, so leaving the page right after typing keeps the last letters too.
  const dkey = `nf_msg_${me}_${id}`; const [loaded, setLoaded] = useState(false); const sending = useRef<Sent | null>(null);
  const unsure = useRef<Sent | null>(null); // sent, and no answer came: nobody knows yet whether it arrived
  const msgsNow = useRef(messages); msgsNow.current = messages;
  useEffect(() => {
    let d = readDraft(dkey);
    if (d?.sending) {
      // Sent just before the page was left: if it arrived, only what was typed after it is still a draft.
      d = arrived(msgsNow.current, d.sending) ? afterSend(d, d.sending) : { text: d.text, photos: d.photos };
      saveDraft(dkey, d);
    }
    if (d?.text) setText(d.text);
    else if (prefill) setText(prefill); // "Question about this bill?": the box starts with the invoice number
    if (Array.isArray(d?.photos)) setPhotos(d.photos.filter(okPhoto).slice(0, MAX_PHOTOS).map((u) => ({ url: u, preview: u })));
    setLoaded(true); // together with the text: until it stands in the box nothing is written, or the draft would be gone for a moment
  }, [dkey, prefill]);
  const theirs = useRef(''); // the draft as another tab wrote it: it is saved already
  useEffect(() => {
    const d = { text, photos: photos.map((p) => p.url) };
    if (!loaded || JSON.stringify(d) === theirs.current) return;
    theirs.current = ''; saveDraft(dkey, { ...d, sending: sending.current ?? unsure.current ?? undefined });
  }, [loaded, dkey, text, photos]);
  // The same chat in a second tab: while this box holds what the other one held, it goes along with it, so words sent there
  // do not stay here to be sent once more. Words of one's own in this tab stay.
  const boxNow = useRef({ text, photos }); boxNow.current = { text, photos };
  useEffect(() => {
    const urls = (d: Draft | null) => (Array.isArray(d?.photos) ? d.photos.filter(okPhoto) : []);
    const follow = (e: StorageEvent) => {
      if (e.key !== dkey || sending.current) return;
      const was = asDraft(e.oldValue), now = asDraft(e.newValue), cur = boxNow.current;
      const words = cur.text === (was?.text ?? '') ? now?.text ?? '' : cur.text;
      const pics = cur.photos.map((p) => p.url).join() === urls(was).join() ? urls(now).map((u) => cur.photos.find((p) => p.url === u) ?? { url: u, preview: u }) : cur.photos;
      theirs.current = JSON.stringify({ text: words, photos: pics.map((p) => p.url) }); setText(words); setPhotos(pics);
    };
    window.addEventListener('storage', follow); return () => window.removeEventListener('storage', follow);
  }, [dkey]);
  const box = useRef<HTMLTextAreaElement>(null);
  // It went out: the box and the stored draft lose what was sent (the draft also when the person already left the chat: this keeps running).
  const went = (s: Sent) => { const d = readDraft(dkey); if (d) saveDraft(dkey, afterSend(d, s)); setText((cur) => restOf(cur, s.text)); setPhotos((cur) => cur.filter((p) => !s.photos.includes(p.url))); };
  async function send(f: FormData) {
    // A second tap while the first message is still on its way sends nothing (a slow line, a double tap).
    if (sending.current) return;
    // The cursor stays in the message box for the next message, when it was there or on Send (not after sending only photos).
    const typing = document.activeElement === box.current || Boolean((document.activeElement as HTMLElement | null)?.closest?.('.composer .send-row'));
    const words = String(f.get('body') ?? ''), pics = f.getAll('photo_url').map(String), was = unsure.current;
    // The same message once more, because no answer came: the server looks first whether it is in the chat already.
    const again = was && was.text === words && was.photos.join() === pics.join() ? was.last : undefined; if (again !== undefined) f.set('again', String(again));
    const s: Sent = { text: words, photos: pics, at: Date.now(), last: again ?? Math.max(0, ...msgsNow.current.map((m) => m.id)) };
    unsure.current = null; sending.current = s; saveDraft(dkey, { ...(readDraft(dkey) ?? { text: s.text, photos: s.photos }), sending: s });
    let r: { error?: string } | undefined;
    try { r = await sendMessage(f); } catch { r = { error: LOST }; }
    sending.current = null;
    if (r?.error) { const d = readDraft(dkey); unsure.current = r.error === LOST ? s : null; if (d) saveDraft(dkey, { text: d.text, photos: d.photos, sending: unsure.current ?? undefined }); setErr(r.error); return; }
    went(s); setErr(null);
    if (typing) box.current?.focus({ preventScroll: true });
    router.refresh();
  }
  // Phones: the composer sits above the bottom bar (CSS) and, while the keyboard is open, above the keyboard: --kb is
  // how much of the screen's bottom the keyboard covers (the visual viewport is shorter than the window). --composer-h
  // lets the newest message stop above the composer when the chat scrolls to it, instead of under it.
  const formRef = useRef<HTMLFormElement>(null); const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport; const w = wrapRef.current;
    if (!vv || !w) return;
    const fit = () => { const kb = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)); w.style.setProperty('--kb', `${kb}px`); };
    fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);
  useEffect(() => {
    const f = formRef.current; const w = wrapRef.current;
    if (!f || !w || typeof ResizeObserver === 'undefined') return;
    const size = () => w.style.setProperty('--composer-h', `${Math.ceil(f.getBoundingClientRect().height)}px`);
    size(); const sizeWatch = new ResizeObserver(size); sizeWatch.observe(f);
    return () => sizeWatch.disconnect();
  }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // No answer came to a message: the chat tells, once it is drawn again. A message that stands in it leaves the box, so nobody sends it twice.
  useEffect(() => {
    const s = unsure.current; if (!s || !arrived(messages, s)) return;
    unsure.current = null; went(s); setErr((e) => (e === LOST ? null : e));
  }, [messages, err]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileRef = useRef<HTMLInputElement>(null);
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    const files = [...list].slice(0, MAX_PHOTOS - photos.length);
    const more = files.length < list.length ? t('Up to {max} photos: the extra ones were not added.', { max: MAX_PHOTOS }) : '';
    setBusy(true); setErr(more || null);
    // Each file by itself: the good ones are attached, and only the bad ones are named, with a word why.
    const got = await uploadChatPhotos(files).catch(() => files.map(() => ({ url: undefined, why: 'send' as const })));
    // Added to the list as it is now: a photo removed while these uploaded stays removed (Codex Part 6 review 9).
    const added = files.flatMap((f, i) => { const url = got[i]?.url; return url ? [{ url, preview: URL.createObjectURL(f) }] : []; });
    setPhotos((cur) => [...cur, ...added].slice(0, MAX_PHOTOS));
    const names = (why: 'read' | 'send') => files.filter((_, i) => got[i]?.why === why).map((f) => f.name).join(', ');
    const unread = names('read'), lost = names('send');
    setErr(got.some((x) => x?.why === 'out') ? SIGNED_OUT : got.some((x) => x?.why === 'other') ? OTHER_NOW : [more, unread && t('We cannot open {names} as a photo here. Pick a JPG or PNG photo.', { names: unread }),
      lost && t('Not uploaded: {names}. Check the connection and add them again.', { names: lost })].filter(Boolean).join(' ') || null);
    setBusy(false);
  }
  const end = useRef<HTMLDivElement>(null);
  // New messages every 5 seconds; the first look comes sooner, so the header and bottom-bar counters drop the messages this
  // visit just marked as read (the page marks them while the shared header was already drawn). Not in a hidden tab: a chat
  // left open on another computer would mark as read what nobody read. And not without a signal (lib/signal): the chat stays
  // to be read, and the line over the box says why nothing new comes.
  const [noSignal, setNoSignal] = useState(false);
  useEffect(() => {
    let here = true, asking = false;
    const look = async () => {
      if (asking || document.visibilityState !== 'visible') return;
      asking = true; const ok = await hasSignal(); asking = false;
      // (not while something pressed here is on its way: Next.js does one after the other, and a refresh behind a press that fails takes the whole page away)
      if (here) { setNoSignal(!ok); if (ok && !sending.current && !document.querySelector('[aria-busy="true"]')) router.refresh(); }
    };
    const soon = setTimeout(look, 1200); const every = setInterval(look, 5000); document.addEventListener('visibilitychange', look);
    return () => { here = false; clearTimeout(soon); clearInterval(every); document.removeEventListener('visibilitychange', look); };
  }, [router]);
  // Jump to the newest message only when the person is already at the bottom or just wrote it; otherwise
  // (reading older messages, filling in a quote) keep the page still and offer a button instead.
  // New items are counted by time, not by how many are shown: a long chat shows its newest 300 messages, so a new one
  // pushes the oldest out and the count stays the same.
  const atEnd = useRef(true); const first = useRef(true);
  const times = [...messages.map((m) => m.at), ...quotes.map((q) => q.at)];
  const newest = times.reduce((a, b) => (b > a ? b : a), '');
  const seenAt = useRef(newest); const timesNow = useRef(times); timesNow.current = times;
  const [fresh, setFresh] = useState(0);
  // Who wrote the newest item, a message or a quote (a quote is the pro's): a quote that comes in while the client reads
  // older messages must not pull the chat down, even when the client's own message was the last one before it.
  const lastMine = [...messages.map((m) => ({ at: m.at, mine: m.mine })), ...quotes.map((q) => ({ at: q.at, mine: role === 'pro' }))]
    .reduce<{ at: string; mine: boolean } | null>((a, b) => (!a || b.at >= a.at ? b : a), null)?.mine ?? false;
  useEffect(() => {
    const on = () => { atEnd.current = innerHeight + scrollY >= document.documentElement.scrollHeight - 240; if (atEnd.current) setFresh(0); };
    addEventListener('scroll', on, { passive: true }); return () => removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    const added = timesNow.current.filter((at) => at > seenAt.current).length; seenAt.current = newest;
    if (first.current || atEnd.current || (added > 0 && lastMine)) { first.current = false; end.current?.scrollIntoView({ block: 'end' }); setFresh(0); }
    else if (added > 0) setFresh((n) => n + added);
  }, [newest, lastMine]);
  // Photos in the chat load after the jump to the newest message and push it down, under the message box: follow them
  // while the person stays at the end (scrolling up stops it).
  useEffect(() => {
    const w = wrapRef.current; if (!w) return;
    const late = [...w.querySelectorAll<HTMLImageElement>('.list img')].filter((i) => !i.complete);
    const follow = () => { if (atEnd.current) end.current?.scrollIntoView({ block: 'end' }); };
    late.forEach((i) => i.addEventListener('load', follow, { once: true }));
    return () => late.forEach((i) => i.removeEventListener('load', follow));
  }, [newest]);
  const warn = !booked && hasContact(text);
  // A business (the pro or the company office) writing to a client cannot offer anything for a review or press over one:
  // said before Send, and the database refuses it too (0078). Chats between colleagues and neighbors are not checked.
  const deal = business ? reviewDeal(text) : null;
  const scam = scamText(text); const letters = text.trim().length; const long = letters > MAX_LETTERS;
  // The page is read again every 5 seconds: the same facts stay the same object, so the typed words are not read again too.
  const facts = JSON.stringify(notePro ?? null); const askPro = useMemo(() => JSON.parse(facts) as NotePro | null, [facts]);
  return (
    <div ref={wrapRef} className="chat">
      <div className="list" role="log" aria-label={t('Messages with {name}', { name: title })} style={{ gap: 8, marginBottom: 14 }}>
        {[...messages.map((m) => ({ at: m.at, m, q: null as QuoteView | null })), ...quotes.map((q) => ({ at: q.at, m: null as Msg | null, q }))].sort((a, b) => a.at.localeCompare(b.at)).map(({ m, q }) => q ? <QuoteCard key={`q${q.id}`} q={q} role={role} mine={mine} today={today} /> : m && (
          <div key={m.id} style={{ alignSelf: m.ours ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
            <div className={m.ours ? 'card bub-mine' : 'card'} style={{ padding: m.photo ? 6 : '10px 14px', borderRadius: 16, whiteSpace: 'pre-wrap' }}>
              {m.photo && <a href={m.photo} target="_blank" rel="noreferrer"><img src={m.photo} alt={t('Photo')} style={{ display: 'block', maxWidth: '100%', width: 260, borderRadius: 12 }} /></a>}
              {m.body && <div style={{ padding: m.photo ? '8px 8px 4px' : 0 }}><Spoken text={m.body} line={linked} /></div>}
              {m.call && <a className="btn sm wrapbtn" href={`tel:${m.call.tel}`} style={{ marginTop: 8 }}>📞 {t('Call {phone}', { phone: m.call.text })}</a>}
            </div>
            {m.scam && !m.ours && <div className="note scam-tip xs" role="note">⚠️ {t(SCAM_TIP)} <a href="?report=scam#report">{t('Report this message')}</a></div>}
            <div className="mu2 xs" style={{ textAlign: m.ours ? 'right' : 'left', marginTop: 2 }} suppressHydrationWarning>{m.auto ? `🤖 ${t('Auto-reply')} · ` : ''}{m.mine ? t('You') : m.who} · <time dateTime={m.at}>{sentAt(m.at, lang)}</time>{m.flagged && ` · ${t('contact details shared before booking')}`}</div>
            {/* A job this pro may not take without a license: a quiet line under the newest such message only. The pro sees a
                hint what to answer, never a reproach. */}
            {asked?.id === m.id && (role === 'pro' ? <div className="note" role="note" style={{ marginTop: 6, padding: '8px 12px', fontSize: 13 }}>{t('Looks like “{job}”: it needs a contractor license, so you can’t take it. Say so to the client.', { job: asked.job })}</div>
              : <div className="mu xs chat-peer" style={{ textAlign: 'right' }}>{askPro ? t('Looks like “{job}”. In California it needs a contractor license, so {name} can’t take it.', { job: asked.job, name: askPro.name }) : t('“{job}” needs a contractor license.', { job: asked.job })} <Link href={`/search?svc=${asked.svc}`}>{t('Who can take it')} →</Link></div>)}
          </div>
        ))}
        {!messages.length && !quotes.length && !shut && <p className="mu">{empty}</p>}
      </div>
      <div className="list" style={{ gap: 10, marginBottom: 10 }}>{notes}{shut}</div>
      <div ref={end} className="chat-end" />
      {!shut && quoteForm && <div style={{ marginBottom: 10 }}>{quoteForm}</div>}
      {!shut && <form ref={formRef} action={send} className="list composer" style={{ gap: 8, background: 'var(--bg)', paddingBlock: 10 }}>
        {fresh > 0 && <button type="button" className="btn sm newmsg" onClick={() => end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })}>↓ {fresh === 1 ? t('New message') : t('{n} new messages', { n: fresh })}</button>}
        <input type="hidden" name="id" value={id} />
        {photos.map((p) => <input key={p.url} type="hidden" name="photo_url" value={p.url} />)}
        {photos.length > 0 && <div className="chat-thumbs">{photos.map((p, i) => (
          <span key={p.preview} className="chat-thumb">
            <img src={p.preview} alt={t('Photo {n}', { n: i + 1 })} />
            <button type="button" className="thumb-x" aria-label={t('Remove photo {n}', { n: i + 1 })} onClick={() => setPhotos((cur) => cur.filter((x) => x.url !== p.url))}>×</button>
          </span>))}
          <span className="mu xs">{t('{n} of {max} photos', { n: photos.length, max: MAX_PHOTOS })}</span></div>}
        {snippets.length > 0 && <div className="chips snips" aria-label={t('Ready replies')}>{snippets.map((sn) => <button type="button" key={sn} className="chip" title={sn} onClick={() => setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${sn}` : sn))}>{sn.length > 42 ? `${sn.slice(0, 40)}…` : sn}</button>)}</div>}
        {/* Sign-in asks no name: a client without one gives it with the first message, so the pro knows whom they answer. */}
        {askName && <label className="f sm">{t('Your name for the pro')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" /></label>}
        {/* Over the box, not under it: when the note comes or goes, the box and Send stay where they are, right above the keyboard. */}
        {askPro && <LicenseNote words={text} pro={askPro} />}
        {noSignal && <div className="note xs" role="status">{t('No connection. New messages come when the signal is back.')}</div>}
        <textarea ref={box} className="inp" name="body" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={long || undefined} aria-label={photos.length ? t('Add a note (optional)') : t('Write a message')} placeholder={photos.length ? t('Add a note (optional)') : t('Write a message')} style={{ minHeight: 60 }} required={!photos.length} />
        <FormError error={err ?? undefined} className="err" />
        {long && <div className="err" role="alert" style={{ fontSize: 13 }}>{t('One message holds up to 4,000 letters, and yours has {n}. Make it shorter, or send it in parts.', { n: letters.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US') })}</div>}
        {deal && <div className="err" role="alert" style={{ fontSize: 13 }}>{t(DEAL_WHY[deal])}</div>}
        {scam && <div className="note" style={{ fontSize: 13 }}>⚠️ {t(SCAM_TIP)}</div>}
        {warn && <div className="note" style={{ fontSize: 13 }}>{t('For your safety, keep talking here until the booking is confirmed. A job agreed on outside NovaFides has no order here, so we have no record of it and cannot help if something goes wrong.')}</div>}
        <div className="send-row" style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          {/* A real button, so it works from the keyboard too; the file picker itself stays hidden. */}
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { attach(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn ghost" aria-label={t('Attach photos')} disabled={busy || photos.length >= MAX_PHOTOS} onClick={() => fileRef.current?.click()}>
            {busy ? t('Uploading…') : <><Icon name="camera" size={18} /> {t('Photo')}</>}
          </button>
          <SendButton off={busy || Boolean(deal) || long} label={t('Send')} busyLabel={t('Sending…')} />
        </div>
      </form>}
    </div>
  );
}
