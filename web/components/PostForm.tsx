'use client';
import { useActionState, useState } from 'react';
import { createPost } from '@/app/social/actions';
import { useT } from './I18n';
import OpenText from './OpenText';
import PhotoPicker from './PhotoPicker';
import { sendKeeping } from '@/lib/keep-form';

export default function PostForm({ friends }: { friends?: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(createPost, undefined);
  // An empty form (no text, no photos) only after each new successful post: the key changes once per success, so a
  // later post that fails (the daily limit, a lost connection) keeps what was typed and picked.
  const [posted, setPosted] = useState(0);
  const [last, setLast] = useState(state);
  if (state !== last) { setLast(state); if (state?.ok) setPosted((n) => n + 1); }
  return (
    <form action={action} onSubmit={(e) => sendKeeping(e, action)} data-flush className="card formcard" key={posted}>
      <b>{t(friends ? 'Share with your friends' : 'Share your work')}</b>
      {friends && <div className="chips">
        <label className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="audience" value="friends" defaultChecked disabled={pending} style={{ marginRight: 6 }} />🔒 {t('Friends only')}</label>
        <label className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="audience" value="public" disabled={pending} style={{ marginRight: 6 }} />🌐 {t('Everyone (also on my page)')}</label>
      </div>}
      <div className="chips">{([['work', 'Finished work'], ['tip', 'Tip'], ['question', 'Question'], ['partner', 'Looking for a partner']] as const).map(([v, l], i) => (
        <label key={v} className="chip" style={{ cursor: 'pointer' }}><input type="radio" name="tag" value={v} defaultChecked={i === 0} disabled={pending} style={{ marginRight: 6 }} />{t(l)}</label>))}</div>
      {/* nothing can be changed while the post is being sent: after it is saved the form starts empty */}
      <textarea className="inp" name="body" maxLength={1000} readOnly={pending} placeholder={t('What did you do today? E.g. “Replaced a 50-gal water heater in San Carlos, new expansion tank and shut-off.”')} style={{ minHeight: 70 }} />
      <p className="note law sm only-partner" style={{ margin: 0 }}>⚖️ {t('For contractor work: without a contractor license you may do small jobs only, and with no hired helper. If the whole job costs $1,000 or more or needs a building permit, a helper without a license may come only as your employee (California Business and Professions Code 7048, 7053, 7118).')}</p>
      <OpenText say="No client names, faces, house numbers or addresses. Up to 3 posts a day." />
      <PhotoPicker name="work_url" prefix="post" max={6} label={t('Add photos')} disabled={pending} closed={friends} />
      {state?.error && <span className="err">{t(state.error)}</span>}
      {state?.ok && <span className="okmsg">{t(state.ok)}</span>}
      <button className="btn sm" disabled={pending} style={{ alignSelf: 'flex-start' }}>{t('Post')}</button>
    </form>
  );
}
