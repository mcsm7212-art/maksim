/* eslint-disable @next/next/no-img-element */
'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { uploadPhotos } from '@/lib/upload';
import Icon from '@/components/Icon';
import { useLang, useT } from '@/components/I18n';
import { sendMessage } from '../actions';
import { TZ } from '@/lib/time';
import QuoteCard, { type QuoteView } from '@/components/QuoteCard';

// Links to NovaFides pages (a pro sent by a friend) open here; any other text stays plain.
const SITE_LINK = /(https:\/\/(?:www\.)?novafides\.pro(?:\/[^\s]*)?)(?=\s|$)/g;
function Linked({ text }: { text: string }) {
  const parts = text.split(SITE_LINK);
  return <>{parts.map((x, i) => i % 2 ? <a key={i} href={x.replace(/^https:\/\/(www\.)?novafides\.pro/, '') || '/'} className="chat-link">{x.replace(/^https:\/\//, '')}</a> : x)}</>;
}
const CONTACT = /(\d{3}[\s.)-]*\d{3}[\s.-]*\d{4})|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|(https?:\/\/|www\.)/i;
type Msg = { id: number; body: string; photo: string | null; mine: boolean; at: string; flagged: boolean; who: string; auto?: boolean };

// The unsent message of one chat and one account, kept in this browser. `sending` marks a message on its way: if the page
// is left or reloaded before the answer, the next visit checks whether it arrived before offering the text again.
type Sent = { text: string; photos: string[]; at: number };
type Draft = { text?: string; photos?: string[]; sending?: Sent };
const readDraft = (k: string): Draft | null => { try { return JSON.parse(localStorage.getItem(k) || 'null') as Draft | null; } catch { return null; } };
const saveDraft = (k: string, d: Draft) => {
  try { if ((d.text ?? '').trim() || d.photos?.length) localStorage.setItem(k, JSON.stringify(d)); else localStorage.removeItem(k); } catch { /* storage full or off */ }
};
// What is left of the text once `sent` went out: words typed after pressing Send stay; a text changed in the middle stays whole.
const restOf = (cur: string, sent: string) => (!sent.trim() ? cur : cur === sent ? '' : cur.startsWith(sent) ? cur.slice(sent.length).trimStart() : cur);
const afterSend = (d: Draft, s: Sent): Draft => ({ text: restOf(d.text ?? '', s.text), photos: (d.photos ?? []).filter((u) => !s.photos.includes(u)) });

export default function Thread({ id, me, messages, booked, quotes = [], role = 'client', quoteForm, snippets = [], askName = false }: { id: string; me: string; messages: Msg[]; booked: boolean; quotes?: QuoteView[]; role?: 'client' | 'pro'; quoteForm?: React.ReactNode; askName?: boolean; snippets?: string[] }) {
  const router = useRouter(); const t = useT(); const lang = useLang();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<{ url: string; preview: string }[]>([]);
  // An unsent message (text and attached photos) is kept in this browser for this chat and this account: it comes back after
  // opening another page or a reload, and is forgotten once sent (navigation review: chat text was lost on leaving the page).
  // It is written on every change, so leaving the page right after typing keeps the last letters too.
  const dkey = `nf_msg_${me}_${id}`; const loaded = useRef(false); const sending = useRef<Sent | null>(null);
  const msgsNow = useRef(messages); msgsNow.current = messages;
  useEffect(() => {
    let d = readDraft(dkey);
    if (d?.sending) {
      // Sent just before the page was left: if it arrived (my message with the same words or photo, not older than the send
      // minus a few minutes for a clock that is off), only what was typed after it is still a draft.
      const s = d.sending;
      const arrived = msgsNow.current.some((m) => m.mine && Date.parse(m.at) >= s.at - 300000 && ((s.text.trim() && m.body.trim() === s.text.trim()) || (m.photo && s.photos.includes(m.photo))));
      d = arrived ? afterSend(d, s) : { text: d.text, photos: d.photos };
      saveDraft(dkey, d);
    }
    if (d?.text) setText(d.text.slice(0, 4000));
    if (Array.isArray(d?.photos)) setPhotos(d.photos.filter((u) => typeof u === 'string' && u.startsWith('http')).slice(0, 6).map((u) => ({ url: u, preview: u })));
    loaded.current = true;
  }, [dkey]);
  useEffect(() => {
    if (loaded.current) saveDraft(dkey, { text, photos: photos.map((p) => p.url), ...(sending.current ? { sending: sending.current } : {}) });
  }, [dkey, text, photos]);
  async function send(f: FormData) {
    const s: Sent = { text: String(f.get('body') ?? ''), photos: f.getAll('photo_url').map(String), at: Date.now() };
    sending.current = s; saveDraft(dkey, { ...(readDraft(dkey) ?? { text: s.text, photos: s.photos }), sending: s });
    let r: { error?: string } | undefined;
    try { r = await sendMessage(f); } catch { r = { error: 'Could not send. Please try again.' }; }
    sending.current = null;
    // Done even when the person already left the chat (this keeps running): the stored draft loses what was sent.
    const d = readDraft(dkey);
    if (r?.error) { if (d) saveDraft(dkey, { text: d.text, photos: d.photos }); setErr(t(r.error)); return; }
    if (d) saveDraft(dkey, afterSend(d, s));
    setText((cur) => restOf(cur, s.text)); setPhotos((cur) => cur.filter((p) => !s.photos.includes(p.url))); setErr(null);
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
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true); setErr(null);
    try {
      const files = [...list].slice(0, 6 - photos.length);
      const urls = await uploadPhotos(files, 'chat');
      setPhotos([...photos, ...files.map((f, i) => ({ url: urls[i], preview: URL.createObjectURL(f) }))]);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const end = useRef<HTMLDivElement>(null);
  // New messages every 5 seconds; the first look comes sooner, so the header and bottom-bar counters drop the messages this
  // visit just marked as read (the page marks them while the shared header was already drawn).
  useEffect(() => {
    const soon = setTimeout(() => router.refresh(), 1200); const every = setInterval(() => router.refresh(), 5000);
    return () => { clearTimeout(soon); clearInterval(every); };
  }, [router]);
  // Jump to the newest message only when the person is already at the bottom or just wrote it; otherwise
  // (reading older messages, filling in a quote) keep the page still and offer a button instead.
  const atEnd = useRef(true); const first = useRef(true); const total = messages.length + quotes.length; const seen = useRef(total);
  const [fresh, setFresh] = useState(0); const lastMine = messages.at(-1)?.mine ?? false;
  useEffect(() => {
    const on = () => { atEnd.current = innerHeight + scrollY >= document.documentElement.scrollHeight - 240; if (atEnd.current) setFresh(0); };
    addEventListener('scroll', on, { passive: true }); return () => removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    const added = total - seen.current; seen.current = total;
    if (first.current || atEnd.current || (added > 0 && lastMine)) { first.current = false; end.current?.scrollIntoView({ block: 'end' }); setFresh(0); }
    else if (added > 0) setFresh((n) => n + added);
  }, [total, lastMine]);
  // Photos in the chat load after the jump to the newest message and push it down, under the message box: follow them
  // while the person stays at the end (scrolling up stops it).
  useEffect(() => {
    const w = wrapRef.current; if (!w) return;
    const late = [...w.querySelectorAll<HTMLImageElement>('.list img')].filter((i) => !i.complete);
    const follow = () => { if (atEnd.current) end.current?.scrollIntoView({ block: 'end' }); };
    late.forEach((i) => i.addEventListener('load', follow, { once: true }));
    return () => late.forEach((i) => i.removeEventListener('load', follow));
  }, [total]);
  const warn = !booked && CONTACT.test(text);
  return (
    <div ref={wrapRef} className="chat">
      <div className="list" style={{ gap: 8, marginBottom: 14 }}>
        {[...messages.map((m) => ({ at: m.at, m, q: null as QuoteView | null })), ...quotes.map((q) => ({ at: q.at, m: null as Msg | null, q }))].sort((a, b) => a.at.localeCompare(b.at)).map(({ m, q }) => q ? <QuoteCard key={`q${q.id}`} q={q} role={role} /> : m && (
          <div key={m.id} style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
            <div className={m.mine ? 'card bub-mine' : 'card'} style={{ padding: m.photo ? 6 : '10px 14px', borderRadius: 16, whiteSpace: 'pre-wrap' }}>
              {m.photo && <a href={m.photo} target="_blank" rel="noreferrer"><img src={m.photo} alt="Photo" style={{ display: 'block', maxWidth: '100%', width: 260, borderRadius: 12 }} /></a>}
              {m.body && <div style={{ padding: m.photo ? '8px 8px 4px' : 0 }}><Linked text={m.body} /></div>}
            </div>
            <div className="mu2 xs" style={{ textAlign: m.mine ? 'right' : 'left', marginTop: 2 }} suppressHydrationWarning>{m.auto ? `🤖 ${t('Auto-reply')} · ` : ''}{m.mine ? t('You') : m.who} · {new Date(m.at).toLocaleString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{m.flagged && ` · ${t('contact details shared before booking')}`}</div>
          </div>
        ))}
        {!messages.length && !quotes.length && <p className="mu">{t('Describe the job, ask about price or time. You can send photos.')}</p>}
        <div ref={end} className="chat-end" />
      </div>
      {quoteForm && <div style={{ marginBottom: 10 }}>{quoteForm}</div>}
      <form ref={formRef} action={send} className="list composer" style={{ gap: 8, background: 'var(--bg)', paddingBlock: 10 }}>
        {fresh > 0 && <button type="button" className="btn sm newmsg" onClick={() => end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })}>↓ {fresh === 1 ? t('New message') : t('{n} new messages', { n: fresh })}</button>}
        <input type="hidden" name="id" value={id} />
        {photos.map((p) => <input key={p.url} type="hidden" name="photo_url" value={p.url} />)}
        {photos.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{photos.map((p, i) => (
          <button type="button" key={p.preview} onClick={() => setPhotos(photos.filter((_, k) => k !== i))} title="Remove" style={{ padding: 0, border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden', background: 'none' }}>
            <img src={p.preview} alt="" style={{ width: 64, height: 64, objectFit: 'cover', display: 'block' }} /></button>))}</div>}
        {snippets.length > 0 && <div className="chips snips" aria-label={t('Ready replies')}>{snippets.map((sn) => <button type="button" key={sn} className="chip" title={sn} onClick={() => setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${sn}` : sn))}>{sn.length > 42 ? `${sn.slice(0, 40)}…` : sn}</button>)}</div>}
        {/* Sign-in asks no name: a client without one gives it with the first message, so the pro knows whom they answer. */}
        {askName && <label className="f sm">{t('Your name for the pro')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" /></label>}
        <textarea className="inp" name="body" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder={photos.length ? t('Add a note (optional)') : t('Write a message')} style={{ minHeight: 60 }} required={!photos.length} />
        {err && <span className="err">{err}</span>}
        {warn && <div className="note" style={{ fontSize: 13 }}>{t('For your safety, keep talking here until the booking is confirmed. Deals made outside NovaFides have no reviews, no record and no help if something goes wrong.')}</div>}
        <div className="send-row" style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <label className="btn ghost" style={{ cursor: 'pointer' }} aria-label={t('Attach photos')}>
            <input type="file" accept="image/*" multiple hidden onChange={(e) => { attach(e.target.files); e.target.value = ''; }} />
            {busy ? t('Uploading…') : <><Icon name="camera" size={18} /> {t('Photo')}</>}
          </label>
          <button className="btn" disabled={busy}>{t('Send')}</button>
        </div>
      </form>
    </div>
  );
}
