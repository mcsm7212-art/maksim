// Whose page stands in a tab, and who is in this browser now (lib/drafts, lib/today-offline): when a page of an account is covered, and
// what a sign-in does to the texts kept in this browser. Run: npx tsx --conditions=react-server tests/unit/whose-page.test.ts
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
class Store { [k: string]: unknown; getItem(k: string) { return Object.prototype.hasOwnProperty.call(this, k) ? String(this[k]) : null; } setItem(k: string, v: string) { this[k] = v; } removeItem(k: string) { delete this[k]; } }
const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002';
const local = new Store(), tab = new Store(), said: string[] = [], doc = { cookie: '' };
Object.assign(globalThis, { document: doc, localStorage: local, sessionStorage: tab, window: { dispatchEvent: (e: { detail?: unknown }) => { said.push(String(e.detail)); return true; } } });
/** The sign-in cookie as the site writes it, whole or cut into two pieces. */
const session = (uid: string) => 'base64-' + Buffer.from(JSON.stringify({ access_token: `x.${Buffer.from(JSON.stringify({ sub: uid })).toString('base64url')}.y`, user: { id: uid, email: 'a@test.local' } })).toString('base64url');
const whole = (uid: string) => `lang=es; sb-abcdef-auth-token=${session(uid)}; theme=dark`, cut = (uid: string) => { const s = session(uid); return `sb-abcdef-auth-token.0=${s.slice(0, 90)}; sb-abcdef-auth-token.1=${s.slice(90)}`; };
void (async () => {
  const d = await import('../../lib/drafts'), t = await import('../../lib/today-offline');
  is('the account of the cookie, whole and in pieces', [t.signedInUid(whole(A)), t.signedInUid(cut(B)), t.signedInUid('lang=es'), t.signedInUid('sb-abcdef-auth-token=broken')], [A, B, '', '']);
  is('is there a sign-in cookie at all', [whole(A), cut(A), 'sb-abcdef-auth-token=broken', '', 'lang=es; nf_owner=1', 'sb-abcdef-auth-token-code-verifier=xyz', 'x-sb-abcdef-auth-token=1'].map((c) => t.hasSignIn(c)), [true, true, true, false, false, false, false]);
  // [covered because another account is here, covered because this one has signed out] for a page of `page`, the account of the cookie, the mark in the browser
  const look = (page: string | null, cookie: string, mark: string | null) => { doc.cookie = cookie; local.removeItem('nf_owner'); if (mark !== null) local.setItem('nf_owner', mark); d.pageFor(page as string); return [d.otherHere(), d.signedOut()]; };
  is('nobody has said whose page it is', [look(null, whole(B), B), look(null, '', null)], [[false, false], [false, false]]);
  is('a guest’s page is never covered', [look('', whole(A), A), look('', '', null), look('', '', B)], [[false, false], [false, false], [false, false]]);
  is('the own page', [look(A, whole(A), A), look(A, cut(A), A)], [[false, false], [false, false]]);
  is('the sign-in ran out: the page stays open to its account', look(A, '', A), [false, false]);
  is('“Sign out” is pressed, the site has not answered yet', look(A, whole(A), null), [false, false]);
  is('signed out', look(A, '', null), [false, true]);
  is('another account: its page has been opened, or only its cookie is there yet, or its sign-in ran out since', [look(A, whole(B), B), look(A, whole(B), A), look(A, '', B)], [[true, false], [true, false], [true, false]]);
  is('the cookie counts more than an old mark', look(A, whole(A), B), [false, false]);
  is('a cookie that cannot be read is not a sign-out', look(A, 'sb-abcdef-auth-token=broken', A), [false, false]);
  // what a sign-in does to the unsent texts
  const keep = () => { for (const s of [local, tab]) for (const k of Object.keys(s)) s.removeItem(k); said.length = 0; local.setItem('nf_msg_1', 'words'); local.setItem('nf_draft_bill_1', 'words'); local.setItem('nf_other', 'stays'); tab.setItem('nf_book_pete', JSON.stringify({ _uid: A, notes: 'x' })); tab.setItem('nf_book_pete_pics', '{}'); };
  const left = () => [local.getItem('nf_msg_1'), local.getItem('nf_draft_bill_1'), tab.getItem('nf_book_pete') && 'request', local.getItem('nf_other'), local.getItem('nf_owner')];
  const come = (page: string, mark: string | null, uid: string) => { keep(); if (mark) local.setItem('nf_owner', mark); d.pageFor(page); d.cameIn(uid); return [left(), [...said], d.pageUid()]; };
  is('a guest signs in: the words go on under that account', come('', null, A), [['words', 'words', 'request', 'stays', A], [A], A]);
  is('the same account again', come(A, A, A), [['words', 'words', 'request', 'stays', A], [A], A]);
  is('another account: nothing of the last one is left, and the forms of its page are not handed over', come(A, A, B), [[null, null, null, 'stays', B], [], B]);
  const foreign = (uid: string | undefined, mark: string) => { keep(); local.setItem('nf_owner', mark); tab.setItem('nf_book_pete', JSON.stringify(uid === undefined ? { notes: 'x' } : { _uid: uid })); return [d.dropForeign('nf_book_pete'), tab.getItem('nf_book_pete') !== null, tab.getItem('nf_book_pete_pics') !== null]; };
  is('a request kept in the tab: own, another’s, a guest’s, from before the marks', [foreign(A, A), foreign(A, B), foreign('', B), foreign(undefined, B)], [[false, true, true], [true, false, false], [false, true, true], [false, true, true]]);
  // the unsent texts of this browser, for the page of this tab (an account's page that arrives late, after somebody else has come in)
  const texts = (page: string, cookie: string, mark: string | null) => { keep(); look(page, cookie, mark); d.unsent.setItem('nf_msg_2', 'new'); d.unsent.removeItem('nf_draft_bill_1'); return [d.unsent.getItem('nf_msg_1'), local.getItem('nf_msg_2'), local.getItem('nf_draft_bill_1')]; };
  is('the own page and a guest’s read and change them', [texts(A, whole(A), A), texts('', '', null)], [['words', 'new', null], ['words', 'new', null]]);
  is('a page whose sign-in ran out does too', texts(A, '', A), ['words', 'new', null]);
  is('the page of an account that is not here any more does neither', [texts(A, whole(B), B), texts(A, '', B), texts(A, '', null)], [[null, null, 'words'], [null, null, 'words'], [null, null, 'words']]);
  // whose words are typed on a page: the account's it was made for, whoever has come in since; on a guest's page, of the one whose sign-in ran out
  const writes = (page: string, mark: string | null) => { look(page, '', mark); return d.writer(); };
  is('whose words are typed here', [writes(A, B), writes(A, null), writes('', A), writes('', null)], [A, A, A, '']);
  // the form of a page names its account before anything else is known, and only while it is there
  look('', whole(B), B); d.formFor(A); is('a form made for an account', [d.formUid(), d.pageUid(), d.otherHere(), d.writer()], [A, A, true, A]);
  d.formFor(null); is('the form is gone', d.formUid(), null); d.pageFor(''); d.formFor(''); is('a form made for a guest', [d.formUid(), d.pageUid()], ['', '']); d.formFor(null);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of whose page it is passed`); process.exit(bad ? 1 : 0);
})();
export {};
