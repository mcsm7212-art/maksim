// Words of the search page's sort and filter choices, shared by the page (empty-state fixes) and its controls.
// No server code here: the controls run on the visitor's phone.
import type { Trade } from './catalog';

/** The four orders of the list, as they stand on screen (an old address with another one opens the best first). */
export const SORTS = ['best', 'soon', 'price', 'near'] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABEL: Record<Sort, string> = { best: 'Best', soon: 'Soonest', price: 'Lowest price', near: 'Nearest' };
export const FILTERS = ['today', 'tomorrow', 'weekend', 'urgent', 'area', 'lic', 'id', 'ins', 'solo', 'co', 'r45', 'photos', 'mine'];
/** The price caps offered for a job; any other amount in an address is ignored (no cap without its chip). */
export const PRICE_CAPS = ['200', '400', '800', '1500'];
/** Days: one at a time (Today, Tomorrow or Weekend). */
export const DAY_FILTERS = ['today', 'tomorrow', 'weekend'];
/** Companies or independent pros: a switch over the list, not a filter in the panel, and never remembered. */
export const KIND_FILTERS = ['co', 'solo'];
/** Use the same rule on both sides. Older cookies may still contain a day or a type of pro. */
export const lastingFilters = (filters: string[]) => filters.filter((k) => FILTERS.includes(k) && !DAY_FILTERS.includes(k) && !KIND_FILTERS.includes(k));
export const FILTER_GROUPS: [string, [string, string][]][] = [
  ['When', [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['weekend', 'Weekend'], ['urgent', '⚡ Urgent calls']]],
  ['Where', [['area', '📍 Works in my area']]],
  ['Checks', [['lic', 'License checked'], ['id', 'ID checked'], ['ins', 'Insurance checked']]],
  ['Quality', [['r45', '★ 4.5+'], ['photos', 'Has work photos'], ['mine', '♥ My pros']]],
];
export const FILTER_LABEL: Record<string, string> = { co: 'Companies', solo: 'Independent pros', ...Object.fromEntries(FILTER_GROUPS.flatMap(([, items]) => items)) };
/** How each order works, in one sentence over the list (`best` and `near` also depend on what is known: app/search). */
export const ORDER_SAY: Record<string, string> = {
  soon: 'The first free time comes first.', price: 'The lowest price set by a pro comes first; those without a price come last.',
};
/** The jobs people look for most in a trade: the list of the whole trade offers them first (only those somebody here does). */
export const COMMON_JOBS: Partial<Record<Trade, string[]>> = {
  plumbing: ['faucet-replacement', 'clogged-toilet', 'sink-tub-or-shower-drain-clearing', 'toilet-installation-replacement', 'tank-water-heater-replacement', 'garbage-disposal-installation', 'under-sink-leak-repair', 'plumbing-diagnostic-visit'],
  electrical: ['outlet-replacement', 'light-fixture-replacement', 'light-switch-or-dimmer-replacement', 'ceiling-fan-installation', 'troubleshooting-tripping-breaker-partial-outage', 'level-2-ev-charger-installation', 'panel-upgrade-100a-to-200a', 'electrical-diagnostic-visit'],
  handyman: ['small-repairs-hourly', 'tv-wall-mounting', 'furniture-assembly', 'drywall-patch-and-repair', 'door-repair-and-adjustment', 'door-lock-and-hardware-replacement', 'shelves-installation', 'gutter-cleaning'],
  construction: ['bathroom-remodel', 'kitchen-remodel', 'flooring-installation-per-room', 'window-replacement', 'roof-repair', 'new-fence-installation', 'drywall-installation-whole-room', 'deck-building'],
};
/** The pros of a trade, for the page heading ("Plumbers · San Jose"). */
export const TRADE_PROS: Record<Trade, string> = { plumbing: 'Plumbers', electrical: 'Electricians', handyman: 'Handymen', construction: 'Construction pros', other: 'Other trades' };
