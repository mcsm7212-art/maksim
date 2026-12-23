import type { Trade } from './catalog';

// Words that make a display name a business name ("Bay Test Plumbing", "Smith & Sons LLC"), not a person's name.
const BUSINESS = /(^|[^a-z])(plumb\w*|electric\w*|handy\w*|construct\w*|build\w*|remodel\w*|roof\w*|paint\w*|repair\w*|services?|solutions?|homes?|company|co|corp|inc|llc|ltd|group|works|&|and sons)([^a-z]|$)/i;

/** The name a client would use on a button or in a line: a business-like display name whole ("Contact Bay Test Plumbing"),
 *  a person's first name ("Contact Rita"). Never the first word of a business name ("Contact Bay"). */
export function callName(name: string): string {
  const n = name.trim();
  return BUSINESS.test(n) ? n : n.split(/\s+/)[0] || n;
}

// The part of a trade's words that a name already says ("Bay Test Plumbing" says plumbing, "Test Valley Electric" says electrical).
const STEM: Record<Trade, RegExp | null> = { plumbing: /plumb/i, electrical: /electric/i, handyman: /handy/i, construction: /construct|build|remodel/i, other: null };
/** Whether a business name already names the trade, so the line under it does not repeat it. */
export const namesTrade = (name: string, trade: Trade, custom?: string | null) => {
  const s = STEM[trade] ?? (custom ? new RegExp(custom.trim().split(/\s+/)[0].replace(/[^a-z]/gi, '').slice(0, 6) || '^$', 'i') : null);
  return Boolean(s && s.test(name));
};

/** The line under a pro's name, in English (the page translates it): the trade said once, as a person's role, and never
 *  again when the name above already says it ("Bay Test Plumbing" gets "Independent pro", not "Independent plumber").
 *  A technician: "Electrician at Test Valley Electric". A business name: that name, and the role only when neither name
 *  says the trade ("Smith & Sons LLC" + "Electrician"). Anyone else: "Independent plumber". `vars` fill the {…}. */
export function tradeLine(p: { name: string; trade: Trade; customTrade?: string | null; businessName?: string | null; company?: { name: string } | null; inCompany?: boolean }):
  { key: string; vars?: Record<string, string>; role?: string } {
  const t = p.trade;
  const custom = (p.customTrade ?? '').trim();
  const said = namesTrade(p.name, t, custom); // the big name already says the trade
  if (p.company) {
    const company = p.company.name;
    if (t !== 'other' && !said) return { key: `${ROLE[t]} at {company}`, vars: { company } };
    return custom && !said ? { key: '{trade} at {company}', vars: { trade: custom, company } } : { key: 'Technician at {company}', vars: { company } };
  }
  // In a company clients cannot see yet (NovaFides has not checked it): a technician, never "independent".
  if (p.inCompany) return { key: 'Technician at a company' };
  if (p.businessName) return { key: p.businessName, role: said || namesTrade(p.businessName, t, custom) ? undefined : t === 'other' ? custom || undefined : ROLE[t] };
  if (said) return { key: 'Independent pro' };
  if (t !== 'other') return { key: `Independent ${ROLE[t].toLowerCase()}` };
  return custom ? { key: 'Independent pro · {trade}', vars: { trade: custom } } : { key: 'Independent pro' };
}
const ROLE: Record<Exclude<Trade, 'other'>, string> = { plumbing: 'Plumber', electrical: 'Electrician', handyman: 'Handyman', construction: 'Builder' };
