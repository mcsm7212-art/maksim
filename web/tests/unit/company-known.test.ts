// Two open pages of one company form (lib/company-known): each writes only what was changed on it, and says what is newer on the site.
// Run: npx tsx --conditions=react-server tests/unit/company-known.test.ts
import { companyChanges, companyFromForm, companyFromRow, companySent, companyWas } from '../../lib/company-known';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const row = { name: 'Bay Pipe Co', city: 'San Mateo', since_year: 2011, warranty_months: 12, about: 'Two vans.\nOpen on Sundays.', accent: '#B87333', base_theme: 'light', logo_url: null };
const form = (x: Record<string, string> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries({ name: 'Bay Pipe Co', city: 'San Mateo', since: '2011', warranty: '12', about: 'Two vans.\r\nOpen on Sundays.', accent: '#b87333', base: 'light', ...x })) f.set(k, v); return f; };
const KEYS = ['name', 'city', 'since', 'warranty', 'about', 'accent', 'base', 'logo'] as const, opened = companyFromRow(row);
const changed = (f: FormData, saved = opened, was = opened) => { const c = companyChanges(companyFromForm(f), was, saved); return [KEYS.filter((k) => c.mine(k)), c.newer]; };

is('nothing was touched: line breaks of a browser and capitals of a colour are no change', changed(form()), [[], []]);
is('spaces around and a zero in front are no change', changed(form({ name: ' Bay Pipe Co ', since: '02011' })), [[], []]);
is('one field was changed', changed(form({ city: 'Burlingame' })), [['city'], []]);
is('the logo counts only when one was chosen or taken away', [changed(form({ logo_url: 'https://x/logo.png' })), changed(form({ logo_removed: '1' }), companyFromRow({ ...row, logo_url: 'https://x/old.png' }), companyFromRow({ ...row, logo_url: 'https://x/old.png' }))], [[['logo'], []], [['logo'], []]]);
const other = companyFromRow({ ...row, name: 'Bay Pipe Company', accent: '#224466' });
is('meanwhile another page saved a name and a colour: they stay, and this page says so', changed(form({ city: 'Burlingame' }), other), [['city'], ['Company', 'Brand']]);
is('the same field on both pages: the later press wins and nothing is called newer', changed(form({ name: 'Bay Pipes' }), companyFromRow({ ...row, name: 'Bay Pipe Company' })), [['name'], []]);
is('an emptied field is a change', changed(form({ about: '', warranty: '' })), [['warranty', 'about'], []]);
is('empty and zero are the same answer', companyChanges(companyFromForm(form({ warranty: '0' })), companyFromRow({ ...row, warranty_months: null }), companyFromRow({ ...row, warranty_months: null })).mine('warranty'), false);
is('what the form knew', [companyWas(form({ was: JSON.stringify(opened) })), companyWas(form()), companyWas(form({ was: '{' })), companyWas(form({ was: '7' }))], [opened, null, null, null]);
// The registration, pressed once more after a lost answer: what was changed in the form since the lost presses is written, what was corrected elsewhere meanwhile stays.
const reg = (x: Record<string, string> = {}) => companyFromForm(form({ license: 'CSLB #1045872', ...x })), stood = companyFromRow({ ...row, license_no: '1045872' }), ALL = [...KEYS, 'license'] as const;
const again = (now: Record<string, string>, sent: Record<string, string>[], saved = stood) => { let w: ReturnType<typeof reg> | null = null; for (const x of sent) w = companySent(w, reg(x)); const c = companyChanges(reg(now), JSON.parse(JSON.stringify(w)), saved); return ALL.filter((k) => c.mine(k)); };
is('the number is compared by its digits, and the page of the company sends none', [reg().license, 'license' in companyFromForm(form())], ['1045872', false]);
is('pressed again with the same words: nothing is written over what stands there now', [again({}, [{}]), again({}, [{}, {}]), again({}, [{}], companyFromRow({ ...row, name: 'Bay Pipe Company', license_no: '1045999' }))], [[], [], []]);
is('the city and the number were corrected in the form after the first press', again({ city: 'Burlingame', license: '1045873' }, [{}]), ['city', 'license']);
is('changed before the second press, and that one was lost too: written with the third', again({ city: 'Burlingame' }, [{}, { city: 'Burlingame' }]), ['city']);
is('changed for the second press and changed back for the third: the first words are written again', again({}, [{}, { city: 'Burlingame' }]), ['city']);
is('emptied for the second press and still empty', again({ about: '' }, [{}, { about: '' }]), ['about']);
is('a logo of the first press was taken away in the form, or another one was chosen', [again({ logo_removed: '1' }, [{ logo_url: 'https://x/a.png' }]), again({ logo_url: 'https://x/b.png' }, [{ logo_url: 'https://x/a.png' }]), again({ logo_url: 'https://x/a.png' }, [{ logo_url: 'https://x/a.png' }]), again({ logo_url: 'https://x/a.png' }, [{}])], [['logo'], ['logo'], [], ['logo']]);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks of a company form on two pages passed`); process.exit(bad ? 1 : 0);
