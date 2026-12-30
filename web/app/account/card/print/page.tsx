import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { redirect } from 'next/navigation';
import { CardBack, CardFront } from '@/components/BizCard';
import PrintButton from '@/components/PrintButton';
import { getMe } from '@/lib/auth';
import { cardData, cardLang } from '@/lib/card-data';
import { getPro } from '@/lib/data';
import { getT, titled } from '@/lib/i18n';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

export const generateMetadata = titled('Print business cards');

export default async function PrintCards({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  if (await otherRole('pro')) return <RolePrompt kind="pro" back="/account/card/print" />;
  const tr = await getT(), card = cardLang((await searchParams).card);
  if (!isLive()) redirect('/');
  const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(`/account/card/print${card === 'en' ? '' : `?card=${card}`}`)}`);
  if (!me.pro) redirect('/account');
  const pro = await getPro(me.pro.slug);
  if (!pro) redirect('/account');
  // (never ten cards without the phone, or without the rest of the pro, because the database did not answer)
  const priv = read(await (await supabaseServer()).from('pro_private').select('card_phone').eq('pro_id', me.id).maybeSingle());
  const d = await cardData(pro, priv?.card_phone ?? null, card);
  const ten = Array.from({ length: 10 });
  return (
    <div className="printwrap">
      <div className="noprint pad" style={{ textAlign: 'center', marginBottom: 16, color: '#222' }}>
        <h1 style={{ fontSize: 22, margin: '0 0 10px', color: 'inherit' }}>{tr('Print business cards')}</h1>
        <PrintButton label={tr('Print')} /> <span style={{ marginLeft: 10, fontSize: 14 }}>{tr('Page 1: fronts. Page 2: backs. Print both sides at 100% scale.')}</span>
      </div>
      <div className="sheet" lang={card}>{ten.map((_, i) => <CardFront key={i} d={d} />)}</div>
      <div className="sheet" lang={card}>{ten.map((_, i) => <CardBack key={i} d={d} />)}</div>
    </div>
  );
}
