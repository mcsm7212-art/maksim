import 'server-only';
import { mayTake } from '@/components/ProCard';
import type { Service, Trade } from './catalog';
import { askedBeyond } from './license-note';
import { takesVisits } from './pro-price';
import type { Pro } from './types';

/**
 * Who would get a request from "Describe your job" (/ask). The one rule for that page and for every link that leads people
 * to it: not an example page, nobody who takes no new jobs now, and when the words clearly name a job for a contractor's
 * license ("change the water heater") only those who may take it, and never a pro who has switched that job off. With nobody left there is nothing to send, so no page
 * may offer it. (The page itself hides nobody for a job that is only read from the words: they may mean something smaller.)
 */
export const canAsk = (p: Pro, job: Service | null): boolean => !p.isDemo && takesVisits(p) && (!job || (mayTake(p, job.id) && !p.servicesOff?.includes(job.id)));
/** Whether such a job is theirs at all: of their trade, or on their list. (By the rule of the law alone any licensed contractor "may take" it, and an electrician puts in no windows.) */
export const doesJob = (p: Pro, job: Service): boolean => p.trade === job.trade || p.services.some((x) => x.id === job.id);
/** The licensed job these words name, for the rule above; null when they name none. */
export const askJob = (words: string | null | undefined, trade: Trade): Service | null => (words ? askedBeyond(words, { trade }) : null);
