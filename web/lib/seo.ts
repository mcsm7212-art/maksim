import { CITIES } from './areas';

/** Public address used in links for Google and social previews. */
export const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://novafides.pro').replace(/\/$/, '');
export const citySlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const cityBySlug = (slug: string) => CITIES.find((c) => citySlug(c.name) === slug) ?? null;
/** Pages that are private or personal: never in Google. */
export const PRIVATE = ['/account', '/admin', '/api', '/auth', '/book', '/business', '/callback', '/chat-photo', '/client', '/closed-photo', '/compare', '/demo',
  '/friends', '/invite', '/invoice', '/join/by', '/lang', '/login', '/lounge', '/messages', '/mode', '/my-home', '/my-pros', '/neighbors', '/orders', '/projects/new', '/report'];
/** The same for robots.txt, each address with all that is under it and no longer one: a plain "/lang" would also close the
 *  page of a pro called /lang-nguyen. */
export const closedPaths = () => PRIVATE.flatMap((p) => [`${p}$`, `${p}/`, `${p}?`]);
