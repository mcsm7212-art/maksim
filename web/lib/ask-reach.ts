import 'server-only';
import { askJob, canAsk } from './ask-who';
import { getMe } from './auth';
import type { Service, Trade } from './catalog';
import { listPros } from './data';
import { covers, miles, proPoint } from './geo';
import { listSaves } from './list-saves';
import { getLoc } from './loc';
import { ownPros } from './own-pros';
import { comesTo } from './rank';
import { isLive } from './supabase/config';
import type { Pro } from './types';

/** Whether "Describe your job" (/ask) with these words has anybody to send it to: the rule of that page, for the links that lead
 *  there from an empty list. Those of the trade who may take it, nobody this client hid or blocked, and not the reader. */
export async function askReaches(words: string, trade: Trade, pros: Pro[]): Promise<boolean> {
  const [me, saves] = await Promise.all([isLive() ? getMe() : null, listSaves()]), job = askJob(words, trade);
  return pros.some((p) => p.trade === trade && canAsk(p, job) && saves.get(p.id) !== 'hidden' && p.id !== me?.id);
}

/** Whether "Find another pro" on an order leads to anybody but the pro or the company it is with (`was`): the people of that list (/search?svc=)
 *  who take jobs now ('hidden': only such as this client hid or blocked). It names those who do this job, by the site's words or their own, and of its trade those who may
 *  take it and come to the client. */
export async function anybodyElse(s: Service | null, was: { pro: string | null; company: string | null }): Promise<'yes' | 'hidden' | 'no'> {
  const [me, saves, { pt }, does, own, trade] = await Promise.all([isLive() ? getMe() : null, listSaves(), getLoc(), listPros(s ? { serviceId: s.id } : {}), s ? ownPros('', [s], s) : [],
    s ? Promise.all([...new Set<Trade>(s.handymanOk ? [s.trade, 'handyman'] : [s.trade])].map((t) => listPros({ trade: t }))) : []]);
  const any = (seen: (p: Pro) => boolean) => {
    const other = (p: Pro) => seen(p) && canAsk(p, null) && p.id !== me?.id && p.id !== was.pro && !(was.company && p.company?.id === was.company);
    if (does.some((p) => other(p) && canAsk(p, s)) || own.some((x) => other(x.p))) return true;
    // (with nobody at all who does the job the list shows those farther away too)
    const empty = !does.some(seen) && !own.some((x) => seen(x.p)), near = (p: Pro) => { const at = pt && proPoint(p); return comesTo(covers(p, pt), at ? miles(pt, at) : null, Boolean(pt)); };
    return trade.flat().some((p) => other(p) && canAsk(p, s) && !p.servicesOff?.includes(s!.id) && (empty || near(p)));
  };
  return any((p) => saves.get(p.id) !== 'hidden') ? 'yes' : any(() => true) ? 'hidden' : 'no';
}
