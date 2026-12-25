import 'server-only';
import { miles, placeOf } from './geo';
import { getLang } from './i18n';
import { makeT } from './i18n-core';
import { getLoc } from './loc';

/** What is odd about the place typed in the form, in the client's language: it is outside the area the site works in, the ZIP
 *  is one we do not know, or the ZIP and the city are far apart. Said while the form is filled in; nothing is refused for it. */
export async function placeSay(city: string, zip: string): Promise<string | null> {
  const c = String(city ?? '').trim().slice(0, 60), z = String(zip ?? '').trim().slice(0, 5); const tr = makeT(await getLang());
  const at = z.length === 5 ? placeOf(z) : null, town = c ? placeOf(c) : null;
  for (const x of [z.length === 5 ? z : '', c]) { const l = x ? await getLoc(x) : null; if (l?.far) return tr('NovaFides works only in the Bay Area for now, from San Francisco to San Jose. {city} is outside it, so these pros may not travel there.', { city: l.city! }); }
  if (z.length === 5 && !at) return c ? tr('We do not know the ZIP {zip}. Check it, or leave only the city.', { zip: z }) : tr('ZIP {zip} is not in our city list yet, so the area needs confirming: pick the city by hand.', { zip: z });
  if (at && town && miles(at, town) > 12) return tr('ZIP {zip} is in {town}, not in {city}. Check the place before you send.', { zip: z, town: at.name, city: c });
  return null;
}
