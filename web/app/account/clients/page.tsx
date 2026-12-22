import ActionForm from '@/components/ActionForm';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { saveClientNote } from './actions';
import KeptInput from '@/components/KeptInput';

export const generateMetadata = titled('My clients', { robots: { index: false } });
export const dynamic = 'force-dynamic';
type Row = { client_id: string; name: string; jobs: number; done: number; last_day: string | null; total: number; note: string; conv: string | null };

/** The pro's own client book: everyone whose job the pro confirmed, with the job count, the last date and a private note. */
export default async function Clients() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My clients')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/account/clients');
  if (!me.pro) redirect('/account');
  const rows = (((await (await supabaseServer()).rpc('pro_clients')).data ?? []) as Row[]);
  const repeat = rows.filter((r) => r.jobs > 1).length;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow"><Link href="/account">{tr('My account')}</Link></div>
      <h1 className="pt">{tr('My clients')} <span className="mu" style={{ fontSize: '.6em' }}>{rows.length}</span></h1>
      <p className="mu">{tr('Everyone whose job you confirmed. Notes are private: only you see them. Clients stay yours: you can always write to them here.')}{repeat > 0 ? ` ${tr('{n} came back more than once.', { n: repeat })}` : ''}</p>
      <div className="list">
        {rows.map((r) => (
          <div key={`${me.id}_${r.client_id}`} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="chips" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <span><b>{r.name}</b>{r.jobs > 1 && <span className="badge ok" style={{ marginLeft: 8 }}>↻ {tr('repeat client')}</span>}<br />
                <span className="mu xs">{tr(r.jobs === 1 ? '{n} job' : '{n} jobs', { n: r.jobs })}{r.done > 0 ? ` · ${tr('{n} done', { n: r.done })}` : ''}{r.total > 0 ? ` · $${Number(r.total).toLocaleString('en-US')}` : ''}{r.last_day ? ` · ${tr('last')}: ${dateLabel(r.last_day + 'T12:00:00', lang)}` : ''}</span></span>
              {r.conv && <Link className="btn ghost sm" href={`/messages/${r.conv}`}>💬 {tr('Message')}</Link>}
            </div>
            <ActionForm action={saveClientNote} className="chips" okText keep><input type="hidden" name="client" value={r.client_id} />
              <KeptInput draft={`client_${me.id}_${r.client_id}`} className="inp" name="note" defaultValue={r.note} maxLength={500} placeholder={tr('My note: gate code, pets, what was installed…')} aria-label={tr('My note')} style={{ flex: '1 1 260px' }} />
              <button className="btn ghost sm">{tr('Save')}</button></ActionForm>
          </div>))}
        {!rows.length && <div className="card empty">{tr('No clients yet. A client appears here when you confirm their first visit.')}</div>}
      </div>
    </div></section>
  );
}
