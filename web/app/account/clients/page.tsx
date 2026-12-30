import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import ActionForm from '@/components/ActionForm';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { FORMS, nForm } from '@/lib/i18n-base';
import { HIDDEN_AMOUNT, usdShort } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { clientGone } from '@/lib/orders';
import { read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { saveClientNote } from './actions';
import { openJobChat } from '@/app/orders/actions';
import Press from '@/components/Press';
import MoneyToggle from '@/components/MoneyToggle';
import KeptInput from '@/components/KeptInput';

export const generateMetadata = titled('My clients', { robots: { index: false } });
export const dynamic = 'force-dynamic';
type Row = { client_id: string; name: string; jobs: number; done: number; last_day: string | null; next_at: string | null; total: number; note: string; conv: string | null };

/** The pro's own client book: everyone whose job the pro confirmed or about whom they keep a private note, with the job count, the day of the last job and of the next visit. */
export default async function Clients() {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/clients" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My clients')}</h1><p className="mu">{tr('Demo mode.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/account/clients');
  if (!me.pro) redirect('/account');
  const sb = await supabaseServer(); const rows = (read(await sb.rpc('pro_clients')) ?? []) as Row[];
  // A client without a chat: the pro opens it from their own open job with them (0091).
  const noChat = rows.filter((r) => !r.conv).map((r) => r.client_id);
  const { data: open } = noChat.length ? await sb.from('bookings').select('id, client_id').eq('pro_id', me.id).is('company_id', null).in('status', ['confirmed', 'on_the_way', 'in_progress']).in('client_id', noChat) : { data: [] };
  const jobOf = new Map(((open ?? []) as { id: string; client_id: string }[]).map((b) => [b.client_id, b.id]));
  const repeat = rows.filter((r) => r.jobs > 1).length, sums = rows.some((r) => Number(r.total) > 0), hide = await moneyHidden();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow"><Link href="/account">{tr('My account')}</Link></div>
      <div className="inv-head"><h1 className="pt">{tr('My clients')} <span className="mu" style={{ fontSize: '.6em' }}>{rows.length}</span></h1>{sums && <MoneyToggle hidden={hide} tr={tr} />}</div>
      <p className="mu">{tr('Clients with a confirmed or finished job, and those you keep a note about. Notes are private: only you see them. You can write to a client here when you have a chat or an open job with them.')}{sums ? ` ${tr('The sum beside a name is what you billed for the finished jobs, or the agreed price where there is no bill.')}` : ''}{repeat > 0 ? ` ${nForm(repeat, lang, FORMS.cameAgain)}` : ''}</p>
      <div className="list">
        {rows.map((r) => (
          <div key={`${me.id}_${r.client_id}`} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="chips" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <span><b>{shownName(r.name, tr, 'Client')}</b>{r.jobs > 1 && <span className="badge ok" style={{ marginLeft: 8 }}>↻ {tr('repeat client')}</span>}<br />
                <span className="mu xs">{r.jobs > 0 ? nForm(r.jobs, lang, FORMS.jobsN) : tr('no confirmed job now')}{r.done > 0 ? ` · ${tr('{n} done', { n: r.done })}` : ''}{r.total > 0 ? ` · ${hide ? HIDDEN_AMOUNT : usdShort(Number(r.total))}` : ''}{r.last_day ? ` · ${tr('last')}: ${dateLabel(r.last_day + 'T12:00:00', lang)}` : ''}{r.next_at ? ` · ${tr('next visit')}: ${dateLabel(r.next_at, lang)}` : ''}</span></span>
              {/* (nobody reads the chat of a closed account any more: it opens to be read) */}
              {r.conv ? <Link className="btn ghost sm" href={`/messages/${r.conv}`}>💬 {tr(clientGone({ client_name: r.name }) ? 'Open the chat' : 'Message')}</Link>
                : jobOf.has(r.client_id) && <Press action={openJobChat} nav><input type="hidden" name="id" value={jobOf.get(r.client_id)} /><button className="btn ghost sm">💬 {tr('Message')}</button></Press>}
            </div>
            <ActionForm action={saveClientNote} className="chips" okText keep><input type="hidden" name="client" value={r.client_id} />
              <KeptInput draft={`client_${me.id}_${r.client_id}`} className="inp" name="note" defaultValue={r.note} maxLength={500} placeholder={tr('My note: gate code, pets…')} aria-label={tr('My note')} style={{ flex: '1 1 260px' }} />
              <button className="btn ghost sm">{tr('Save')}</button></ActionForm>
          </div>))}
        {!rows.length && <div className="card empty">{tr('No clients yet. A client appears here when you confirm their first visit.')}</div>}
      </div>
    </div></section>
  );
}
