// What the form of the company page knew as saved when it was opened (the hidden field `was`), as lib/profile-known does it for a pro: a
// page left open in another tab or on another device never puts an older name, city or colour back over a newer one, because only what
// was changed on that page is written. No server code here: the form and the server compare in the same way.
// (`license`: only while the company is being registered. Its own page shows the number, and only a new check changes it.)
export type CompanyKnown = Partial<Record<'name' | 'city' | 'since' | 'warranty' | 'about' | 'accent' | 'base' | 'logo' | 'license', string>>;

// (a browser sends the line breaks of a text as \r\n; "2011" and "02011", "" and "0" are the same answer)
const text = (v: unknown) => String(v ?? '').replace(/\r\n?/g, '\n').trim(), num = (v: unknown) => String(Number(v) || 0);

/** The form as it is filled in now. The logo is in it only when another one was chosen here, or when it was taken away. */
export function companyFromForm(f: FormData): CompanyKnown {
  return { name: text(f.get('name')), city: text(f.get('city')), since: num(f.get('since')), warranty: num(f.get('warranty')), about: text(f.get('about')),
    accent: text(f.get('accent')).toLowerCase(), base: text(f.get('base')), ...(f.get('logo_url') || f.get('logo_removed') ? { logo: text(f.get('logo_url')) } : {}),
    ...(f.has('license') ? { license: text(f.get('license')).replace(/\D/g, '') } : {}) };
}
/** Presses of the registration that nobody answered: what the site may know by now, as the hidden field `was` of the next one. A field that was sent in two different ways counts as
 *  changed, whichever of the two arrived: what the next press says is written then. */
export const companySent = (before: CompanyKnown | null, now: CompanyKnown): CompanyKnown => (!before ? now
  : Object.fromEntries([...new Set([...Object.keys(before), ...Object.keys(now)] as (keyof CompanyKnown)[])].map((k) => [k, (before[k] ?? '') === (now[k] ?? '') ? now[k] ?? '' : '\0'])));
/** The same from the saved row (companies). */
export function companyFromRow(c: { name?: string | null; city?: string | null; since_year?: number | null; warranty_months?: number | null; about?: string | null; accent?: string | null; base_theme?: string | null; logo_url?: string | null; license_no?: string | null }): Required<CompanyKnown> {
  return { name: text(c.name), city: text(c.city), since: num(c.since_year), warranty: num(c.warranty_months), about: text(c.about), accent: text(c.accent).toLowerCase(), base: text(c.base_theme), logo: text(c.logo_url), license: text(c.license_no) };
}
/** The hidden field `was`; null: a page without it (an older one), then the form is compared with what is saved now. */
export function companyWas(f: FormData): CompanyKnown | null {
  try { const w = JSON.parse(String(f.get('was') ?? 'null')); return w && typeof w === 'object' ? w as CompanyKnown : null; } catch { return null; }
}
/** Which fields were changed on this page, and which parts of the form were changed elsewhere since it was opened (they stay as they are saved). */
export function companyChanges(now: CompanyKnown, was: CompanyKnown, saved: CompanyKnown): { mine: (k: keyof CompanyKnown) => boolean; newer: string[] } {
  const mine = (k: keyof CompanyKnown) => k in now && now[k] !== (was[k] ?? '');
  const later = (keys: (keyof CompanyKnown)[]) => keys.some((k) => !mine(k) && (saved[k] ?? '') !== (was[k] ?? ''));
  return { mine, newer: [...(later(['name', 'city', 'since', 'warranty', 'about']) ? ['Company'] : []), ...(later(['accent', 'base', 'logo']) ? ['Brand'] : [])] };
}
