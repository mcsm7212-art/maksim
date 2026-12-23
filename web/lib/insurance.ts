import type { InsuranceKind } from './types';

/** The kind of insurance an admin saw (0086), as a chip and the checks list name it. California: an "insured" claim
 *  names the kind of insurance (B&P 7027.4), and "bonded" is never said. English keys: the page translates them. */
export const INSURANCE: Record<InsuranceKind, { chip: string; seen: string }> = {
  liability: { chip: 'Liability insurance', seen: 'a NovaFides admin saw a general liability insurance document' },
  workers_comp: { chip: 'Workers’ comp insurance', seen: 'a NovaFides admin saw a workers’ compensation insurance document' },
  both: { chip: 'Liability and workers’ comp insurance', seen: 'a NovaFides admin saw general liability and workers’ compensation insurance documents' },
};
