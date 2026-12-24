// Words of the search page's sort and filter choices, shared by the page (empty-state fixes) and its controls.
// No server code here: the controls run on the visitor's phone.
import type { Trade } from './catalog';

export const SORT_LABEL: Record<string, string> = {
  best: 'Best', near: 'Nearest', soon: 'Soonest', price: 'Lowest price',
  rating: 'Top rated', similar: 'Chosen by similar clients', fast: 'Fastest reply', jobs: 'Most jobs',
};
export const MAIN_SORTS = ['best', 'near', 'soon', 'price']; // always on screen; the rest are under "More"
/** The price caps offered for a job; any other amount in an address is ignored (no cap without its chip). */
export const PRICE_CAPS = ['200', '400', '800', '1500'];
/** Days: one at a time (Today, Tomorrow or Weekend). */
export const DAY_FILTERS = ['today', 'tomorrow', 'weekend'];
/** Companies or independent pros: a switch over the list, not a filter in the panel, and never remembered. */
export const KIND_FILTERS = ['co', 'solo'];
export const FILTER_GROUPS: [string, [string, string][]][] = [
  ['When', [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['weekend', 'Weekend'], ['urgent', '⚡ Urgent calls']]],
  ['Where', [['area', '📍 Works in my area']]],
  ['Checks', [['lic', 'License checked'], ['id', 'ID checked'], ['ins', 'Insurance checked']]],
  ['Quality', [['r45', '★ 4.5+'], ['photos', 'Has work photos'], ['mine', '♥ My pros']]],
];
export const FILTER_LABEL: Record<string, string> = { co: 'Companies', solo: 'Independent pros', ...Object.fromEntries(FILTER_GROUPS.flatMap(([, items]) => items)) };
/** How each order works, in one sentence over the list (`best` and `near` also depend on what is known: app/search). */
export const ORDER_SAY: Record<string, string> = {
  soon: 'The first free time comes first.', price: 'The lowest price set by a pro comes first; those without a price come last.', rating: 'The highest rating comes first.',
  fast: 'The fastest to reply come first.', jobs: 'The most jobs done on NovaFides come first.', similar: 'Pros chosen by clients with picks like yours come first.',
};
/** The pros of a trade, for the page heading ("Plumbers · San Jose"). */
export const TRADE_PROS: Record<Trade, string> = { plumbing: 'Plumbers', electrical: 'Electricians', handyman: 'Handymen', construction: 'Construction pros', other: 'Other trades' };
