'use client';
import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { createPost } from '@/app/social/actions';
import FormError from './FormError';
import { useT } from './I18n';
import KeepForm, { forgetKept } from './KeepForm';
import OpenText from './OpenText';
import PhotoPicker from './PhotoPicker';
import { sendKeeping } from '@/lib/keep-form';
import { careful } from '@/lib/careful';
import { newKey } from '@/lib/drafts';
import { WENT_FIRST } from '@/lib/lost';

/** Finished work or advice for everyone, or (from the friends page) for friends only. Stands inside a fold with its name on it. */
export default function PostForm({ friends, waits }: { friends?: boolean; /** the pro's profile is not checked yet: nobody else sees the post until then */ waits?: boolean }) {
  const t = useT(); const draft = friends ? 'post_friends' : 'post'; // what is not posted yet stays in this browser, its photos in this tab
  const [state, action, pending] = useActionState(careful(createPost, undefined, (r) => { if (r?.ok) forgetKept(draft); }, draft), undefined, friends ? '/friends?new=1' : '/feed?new=1'); // (sent before the script has loaded, it answers there)
  // An empty form (no text, no photos) only after each new successful post: the key changes once per success, so a
  // later post that fails (the daily limit, a lost connection) keeps what was typed and picked.
  const [posted, setPosted] = useState(0);
  const [last, setLast] = useState(state), [over, setOver] = useState<typeof state>(undefined); // `over`: the answer after which the next post was begun: "Posted." is not said beside its words
  // One post, one key, however often it is sent (createPost): a new one when this post stands, also when an earlier press of it does.
  // (A reload in between brings the words back, and the same key with them.)
  const [key, setKey] = useState(''), kept = `nf_book_key_${draft}`;
  useEffect(() => { let k = ''; try { k = sessionStorage.getItem(kept) ?? ''; } catch { /* storage off */ } setKey(k || newKey()); }, [kept]);
  useEffect(() => { if (key) try { sessionStorage.setItem(kept, key); } catch { /* storage off */ } }, [key, kept]);
  if (state !== last) { setLast(state); if (state?.ok) setPosted((n) => n + 1); if (state?.ok || state?.error === WENT_FIRST) setKey(newKey()); }
  return (
    <form action={action} onSubmit={(e) => sendKeeping(e, action)} onInput={state?.ok ? () => setOver(state) : undefined} data-flush className="card formcard" key={posted}>
      <input type="hidden" name="submit_key" value={key} />
      {friends && <div className="chips" role="group" aria-label={t('Who sees it')}>
        <label className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="audience" value="friends" defaultChecked disabled={pending} style={{ marginRight: 6 }} />🔒 {t('Friends only')}</label>
        <label className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="audience" value="public" disabled={pending} style={{ marginRight: 6 }} />🌐 {t('Everyone (also on my page)')}</label>
      </div>}
      {/* a question goes to Questions, a call for a hand to the Pro Lounge: here is finished work and advice only */}
      <div className="chips only-public" role="group" aria-label={t('What is it?')}>{([['work', 'Finished work'], ['tip', 'Tip']] as const).map(([v, l], i) => (
        <label key={v} className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="tag" value={v} defaultChecked={i === 0} disabled={pending} style={{ marginRight: 6 }} />{t(l)}</label>))}</div>
      {/* nothing can be changed while the post is being sent: after it is saved the form starts empty */}
      <textarea className="inp eg" name="body" maxLength={1000} readOnly={pending} placeholder={t('What did you do today? E.g. “Replaced a 50-gal water heater in San Carlos, new expansion tank and shut-off.”')} aria-label={t('What did you do today?')} />
      <OpenText say="No client names, faces, house numbers or addresses. Up to 3 posts a day." english />
      <PhotoPicker name="work_url" prefix="post" draft={draft} max={6} label={t('Add photos')} disabled={pending} closed={friends} />
      {(waits || !friends) && <p className="mu xs" style={{ margin: 0 }}>👁 {t(waits ? 'Others will see your posts once your profile is checked.' : 'Everyone can see this post: here and on your page.')}</p>}
      <KeepForm id={draft} />
      <FormError error={state?.error} className="err" />
      {state?.ok && state !== over && <span className="okmsg" role="status">{t(state.ok)}</span>}
      <button className="btn" disabled={pending} style={{ alignSelf: 'flex-start' }}>{t('Post')}</button>
      <p className="mu xs" style={{ margin: 0 }}>{t('A question for the pros?')} <Link className="tap" href="/questions?ask=1">{t('Questions')}</Link> · {t('Need a hand on a job?')} <Link className="tap" href="/lounge?kind=help&new=1">{t('Pro Lounge')}</Link></p>
    </form>
  );
}
