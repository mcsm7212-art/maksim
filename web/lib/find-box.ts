// Everything the search box needs to read words while they are typed, in one piece. It comes to the phone after the page
// (import() in components/SearchBox.tsx): the word tables are ten times larger than the box itself.
export { serviceById, tradeLabel, TRADES } from './catalog';
export { worstDanger } from './danger';
export { searchRanked, typoFix } from './find-jobs';
export { askWords, namesFor, onEnter, pageWords, placeSaid } from './find-typing';
export { askedHref, placeIn, whoAsked } from './who-asked';
