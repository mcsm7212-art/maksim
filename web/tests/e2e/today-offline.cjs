// Today with no signal (Part 7, package 7). Local copy only: needs the production build (the service worker registers
// only there) and the local stack. A pro's Today keeps today's and tomorrow's confirmed visits and the job under way on
// the phone; with no signal the "No connection" page lists them: time, job, the client's first name and initial, the
// address, the notes, a Call button for the phone the client gave and directions. Not kept: requests (the street is
// hidden until the visit is confirmed), visits after tomorrow, other pros' visits. Notes are shown as text, never as
// markup; only the booking's last line gives the phone. The job under way still shows after midnight (and two days
// later). Russian words follow the pro's language. Shown only to the pro who saved it; forgotten on sign-out (an open
// "No connection" page lets go of it too), when the sign-in ends (also with no signal), when a client or another pro
// signs in on that phone, and after 3 days (an open page too). Fits a 320 px phone.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = process.env.BASE || 'http://localhost:3100';
const MAIL=process.env.MAIL||'http://127.0.0.1:54324'; // the mail of the test copy (another copy: its own port, and PGDATABASE for its database)
const PG = 'PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres';
const sql = (q) => execSync(`${PG} -tAc "${q.replace(/"/g, '\\"')}"`).toString().trim();
async function code(email) {
  for (let i = 0; i < 30; i++) {
    const r = await (await fetch(MAIL+'/api/v1/search?query=to:' + encodeURIComponent(email))).json();
    if (r.messages && r.messages.length) { const m = await (await fetch(MAIL+'/api/v1/message/' + r.messages[0].ID)).json(); const c = (m.Text || m.HTML).match(/\b(\d{6})\b/); if (c) return c[1]; }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error('no mail for ' + email);
}
const errs = [];
async function signIn(c, email) {
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(email + ' ' + p.url() + ' ' + e.message.slice(0, 160)));
  await p.goto(B + '/login');
  // the sign-in page remembers the last email on this phone ("Continue as p•••@…"): this test signs in someone else too
  const another = p.locator('button:has-text("Use another email"), a:has-text("Use another email")').first();
  await p.waitForSelector('input[type=email]:visible, button:has-text("Use another email"), a:has-text("Use another email")', { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(300); // the remembered email replaces the form once the page has started
  if (await another.isVisible().catch(() => false)) await another.click();
  if (!(await p.locator('input[type=email]').isVisible().catch(() => false))) await p.waitForSelector('input[type=email]', { timeout: 8000 }).catch(async () => { throw new Error(`no sign-in form for ${email}: ${p.url()} :: ${(await p.locator('body').innerText()).slice(0, 200).replace(/\s+/g, ' ')}`); });
  await p.fill('input[type=email]', email); await p.click('button:has-text("Send code")');
  await p.waitForSelector('input[autocomplete=one-time-code]'); await p.fill('input[autocomplete=one-time-code]', await code(email));
  await p.waitForURL(/account/);
  return p;
}
const KEY = 'nf_today';
const kept = (p) => p.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return 'unreadable'; } }, KEY);
// The page saves (or forgets) the list once it has started in the browser: wait for a list saved after `since`, or for none.
const keptAfter = async (p, since) => { await p.waitForFunction(([k, t]) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return Boolean(v && v.at >= t); } catch { return false; } }, [KEY, since], { timeout: 10000 }).catch(() => {}); return kept(p); };
// The signal comes back: the "No connection" page then reloads itself, as on a real phone; wait until that is done (a
// step that starts before it would be cut short by it)
const online = async (pg) => { await Promise.all([pg.waitForEvent('load', { timeout: 15000 }).catch(() => {}), pg.context().setOffline(false)]); };
const gone = async (p) => { await p.waitForFunction((k) => localStorage.getItem(k) === null, KEY, { timeout: 5000 }).catch(() => {}); return (await kept(p)) === null; };
// Pacific day as YYYY-MM-DD, n days from now (the same way the page and the server count days)
const day = (n = 0) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value])); return new Date(Date.UTC(+p.year, +p.month - 1, +p.day + n)).toISOString().slice(0, 10); };
// a Pacific wall-clock time on a day n days from today, as SQL
const at = (n, hm) => `(((now() at time zone 'America/Los_Angeles')::date + ${n}) + time '${hm}') at time zone 'America/Los_Angeles'`;

(async () => {
  const b = await chromium.launch(); let ok = 0;
  const chk = (c, m, info) => { if (!c) throw new Error(m + (info ? ' :: ' + String(info).slice(0, 400) : '')); ok++; console.log('✓', m); };
  const R = Date.now().toString(36); const em = (n) => `${n}-${R}@test.local`;
  const uid = (n) => sql(`select id from auth.users where email='${em(n)}'`);
  try {
    const phone = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.route((x) => !['127.0.0.1', 'localhost'].includes(new URL(x).hostname), (r) => r.abort());
    // the people: Pat the pro, Olga another pro, Kenneth the client
    for (const n of ['olga', 'ken']) { const c = await b.newContext(); await (await signIn(c, em(n))).close(); await c.close(); }
    let p = await signIn(phone, em('pat'));
    const P = uid('pat'), O = uid('olga'), K = uid('ken');
    sql(`insert into pros (id, slug, display_name, trade, status) values ('${P}', 'pat-${R}', 'Pat Pro', 'plumbing', 'verified'), ('${O}', 'olga-${R}', 'Olga Pro', 'plumbing', 'verified')`);
    sql(`update profiles set role='pro' where id in ('${P}','${O}')`);
    sql(`update profiles set full_name='Kenneth Tran' where id='${K}'`);
    // (the request is made as the office's: the client's own requests must take a time from the pro's calendar)
    const book = (pro, st, when, svc, addr, notes, by = 'client') => sql(`insert into bookings (client_id, pro_id, service_id, status, starts_at, address, notes, chosen_by) values ('${K}', '${pro}', ${svc ? `'${svc}'` : 'null'}, '${st}', ${when}, '${addr}', '${notes.replace(/'/g, "''")}', '${by}') returning id`).split('\n')[0];
    // the client wrote a neighbour's number in the notes; the booking form added the client's own phone as the last line
    book(P, 'confirmed', at(0, '11:00'), 'faucet-replacement', '12 Oak St, San Mateo, CA 94401', 'Back gate code 1234\n📞 (650) 555-0111\n<img src=x onerror="window.__x=1">\n📞 (650) 555-0142');
    book(P, 'confirmed', at(1, '09:00'), 'running-toilet-repair', '40 Elm Ave, Redwood City, CA 94061', 'TOMORROW-NOTE');
    // (tomorrow 14:00: within the two days Today keeps, and never on Pat's 11:00 or 9:00 visits, whatever the time of the run)
    book(P, 'requested', at(1, '14:00'), 'running-toilet-repair', 'San Mateo', 'REQUEST-ONLY', 'office');
    book(P, 'confirmed', at(3, '10:00'), 'running-toilet-repair', '9 Far Rd, Daly City, CA 94014', 'LATER-ONLY');
    book(O, 'confirmed', at(0, '13:00'), 'faucet-replacement', '77 Not Pat St, San Mateo, CA 94401', 'OTHER-PRO-ONLY');
    book(P, 'in_progress', at(-1, '16:00'), 'sink-tub-or-shower-drain-clearing', '5 Pine Ct, Foster City, CA 94404', 'UNDER-WAY-NOTE');
    await p.close();

    // 1. Today keeps the visits on the phone; the service worker is in charge of the page
    p = await phone.newPage(); p.on('pageerror', (e) => errs.push('pat ' + p.url() + ' ' + e.message.slice(0, 160)));
    let since = Date.now();
    await p.goto(B + '/account');
    chk(await p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 15000))])), 'the "No connection" worker is installed');
    if (!(await p.evaluate(() => Boolean(navigator.serviceWorker.controller)))) { since = Date.now(); await p.reload(); }
    chk(await p.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'the "No connection" worker is in charge of Today');
    const s = await keptAfter(p, since);
    chk(s && s.v === 1 && s.uid === P && typeof s.at === 'number', 'Today keeps its visits on the phone for the signed-in pro', JSON.stringify(s));
    const t0 = (s.days[day(0)] || {}).jobs || [], t1 = (s.days[day(1)] || {}).jobs || [];
    const all = JSON.stringify(s);
    chk(t0.length === 1 && t0.some((j) => j.who === 'Kenneth T.' && j.addr.startsWith('12 Oak St') && j.tel === '6505550142' && j.telText === '(650) 555-0142' && /Back gate code 1234/.test(j.notes) && !/555-0142/.test(j.notes) && /📞 \(650\) 555-0111/.test(j.notes)),
      "today: the confirmed visit with the client's first name and initial, the address, the notes and the phone from the booking's last line", JSON.stringify(t0));
    chk(Array.isArray(s.going) && s.going.length === 1 && /UNDER-WAY-NOTE/.test(s.going[0].notes) && s.going[0].st === 'Work in progress' && s.going[0].t.includes('·'), 'the job under way since yesterday is kept apart, with its date and time', JSON.stringify(s.going));
    chk(t1.length === 1 && /TOMORROW-NOTE/.test(t1[0].notes), "tomorrow's visit is kept too", JSON.stringify(t1));
    chk(!/REQUEST-ONLY|LATER-ONLY|OTHER-PRO-ONLY/.test(all), 'not kept: a request (street hidden until confirmed), a visit after tomorrow, another pro’s visit');

    // 2. No signal: the "No connection" page lists today's visits
    await phone.setOffline(true);
    await p.reload({ waitUntil: 'load' });
    const txt = await p.locator('body').innerText();
    chk(/Today/.test(await p.locator('h1:visible').innerText()) && /offline/i.test(txt.slice(0, 200)), 'with no signal Today opens: the heading says Today and the page says it is offline', txt.slice(0, 200));
    chk(txt.includes('Kenneth T.') && txt.includes('12 Oak St, San Mateo, CA 94401') && txt.includes('Back gate code 1234') && txt.includes('Faucet'), 'the visit shows the client, the address, the notes and the job', txt.slice(0, 600));
    chk(await p.locator('a[href="tel:6505550142"]').count() === 1 && /\(650\) 555-0142/.test(await p.locator('a[href="tel:6505550142"]').innerText()), 'a Call button for the phone the client gave (calls work without internet)');
    chk(await p.locator(`a[href*="${encodeURIComponent('12 Oak St, San Mateo, CA 94401')}"]`).count() === 1, 'a Directions button to the address');
    chk(txt.includes('<img src=x onerror="window.__x=1">') && await p.evaluate(() => window.__x === undefined && !document.querySelector('main img')), "the client's notes are shown as text, never run as markup");
    chk(/Tomorrow/.test(txt) && txt.includes('TOMORROW-NOTE') && txt.includes('UNDER-WAY-NOTE'), "tomorrow's visit and the job under way are listed too");
    chk(/Saved: \d{1,2}:\d{2}/.test(txt), 'the page says when the list was saved', txt.match(/Saved:[^\n]*/)?.[0]);
    // a narrow phone: nothing sticks out
    await p.setViewportSize({ width: 320, height: 640 });
    chk(await p.evaluate(() => document.documentElement.scrollWidth <= 320), 'the list fits a 320 px phone', await p.evaluate(() => document.documentElement.scrollWidth));
    await p.setViewportSize({ width: 390, height: 844 });
    // another page opened with no signal shows the same list (in a new tab: in this test browser, leaving the "No
    // connection" page fires a short "online" there, and the page then reloads itself as it does when the signal is back)
    const other = await phone.newPage(); await other.goto(B + '/orders', { waitUntil: 'load' });
    chk(other.url() === B + '/orders' && await other.locator('#day:not([hidden])').count() === 1 && (await other.locator('body').innerText()).includes('Kenneth T.'), 'any page opened with no signal shows today’s visits', other.url());
    await other.close();
    // the page lets go of the list as soon as it is forgotten in another tab (as signing out there does)
    const tab = await phone.newPage(); await tab.goto(B + '/offline.html', { waitUntil: 'load' });
    const v0 = await kept(tab);
    const before = await p.locator('#day:not([hidden])').count() === 1 && (await p.locator('body').innerText()).includes('Kenneth T.');
    // noted in the tab's session memory: the list left the screen before the page went to be drawn again
    await p.evaluate(() => {
      const day = document.getElementById('day');
      new MutationObserver(() => { if (day.hidden && !document.getElementById('dl').firstChild) sessionStorage.setItem('dropped', '1'); }).observe(day, { attributes: true, childList: true, subtree: true });
    });
    await Promise.all([p.waitForEvent('load', { timeout: 10000 }).catch(() => {}), tab.evaluate((k) => localStorage.removeItem(k), KEY)]);
    chk(before && await p.evaluate(() => sessionStorage.getItem('dropped')) === '1' && /No connection/.test(await p.locator('h1:visible').innerText()) && !(await p.locator('body').innerText()).includes('Kenneth'),
      'an open "No connection" page takes the list off the screen at once when it is forgotten in another tab');
    await tab.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(v0)]); await tab.close();
    // after midnight: a list saved yesterday at 11:30 PM still shows the job under way first, then today's visits (kept
    // yesterday as "tomorrow")
    const midnight = Number(sql("select (extract(epoch from (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')) * 1000)::bigint"));
    const y = { ...v0, at: midnight - 30 * 60e3, days: { [day(-1)]: v0.days[day(0)], [day(0)]: v0.days[day(1)] } };
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(y)]);
    await p.reload({ waitUntil: 'load' });
    const mid = await p.locator('body').innerText();
    chk(mid.indexOf('UNDER-WAY-NOTE') > 0 && mid.indexOf('UNDER-WAY-NOTE') < mid.indexOf('TOMORROW-NOTE') && !mid.includes('Back gate code') && /Saved: [A-Z][a-z]{2},? \d{1,2}:\d{2}/.test(mid),
      'after midnight the job under way still shows first, then the day’s visits, with the day it was saved', mid.slice(0, 500));
    // two days later (saved the day before yesterday at 11:30 PM): the job under way still shows, and no "No visits
    // today", since today's visits were not kept
    const y2 = { ...v0, at: midnight - 24 * 3600e3 - 30 * 60e3, days: { [day(-2)]: v0.days[day(0)], [day(-1)]: v0.days[day(1)] } };
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(y2)]);
    await p.reload({ waitUntil: 'load' });
    const two = await p.locator('body').innerText();
    chk(/^Today · [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/.test(await p.locator('h1:visible').innerText()) && two.includes('UNDER-WAY-NOTE') && !two.includes('No visits today') && !two.includes('TOMORROW-NOTE') && !two.includes('Back gate code'),
      'two days later the job under way still shows, without “No visits today”', two.slice(0, 400));
    // another account's list is not shown with this pro signed in here, and is forgotten
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ...v0, uid: 'someone-else' })]);
    await p.reload({ waitUntil: 'load' });
    chk(/No connection/.test(await p.locator('h1:visible').innerText()) && (await kept(p)) === null, 'another account’s list is not shown on this phone, and is forgotten');
    // an open page lets go of the list once it turns 3 days old, when it is looked at again (nothing else changes: the
    // list is 4 seconds short of 3 days when the page opens)
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ...v0, at: Date.now() - 3 * 864e5 + 4000 })]);
    await p.reload({ waitUntil: 'load' });
    const was = await p.locator('#day:not([hidden])').count() === 1 && (await p.locator('body').innerText()).includes('UNDER-WAY-NOTE');
    await p.waitForTimeout(5000);
    await Promise.all([p.waitForEvent('load', { timeout: 10000 }).catch(() => {}), p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))).catch(() => {})]);
    chk(was && /No connection/.test(await p.locator('h1:visible').innerText()) && (await kept(p)) === null, 'an open page lets go of the list when it turns 3 days old and is looked at again');
    // the same for a list kept but not shown (saved days ago, no job under way): it goes too
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ...v0, going: [], at: Date.now() - 3 * 864e5 + 4000, days: { [day(-3)]: v0.days[day(0)], [day(-2)]: v0.days[day(1)] } })]);
    await p.reload({ waitUntil: 'load' });
    const hid = /No connection/.test(await p.locator('h1:visible').innerText()) && (await kept(p)) !== null;
    await p.waitForTimeout(5000);
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    chk(hid && (await kept(p)) === null, 'a list kept but not shown is forgotten too when it turns 3 days old');
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(v0)]);
    await online(p);
    chk(await p.locator('#day').count() === 0 && /Today/.test(await p.locator('h1').first().innerText()), 'when the signal is back, the page opens by itself', p.url());

    // 3. The pro's language: Russian words, saved with the visits
    await phone.addCookies([{ name: 'lang', value: 'ru', url: B }]);
    since = Date.now(); await p.goto(B + '/account', { waitUntil: 'load' });
    chk((await keptAfter(p, since))?.lang === 'ru', 'the visits are kept with the words in the pro’s language');
    await phone.setOffline(true); await p.reload({ waitUntil: 'load' });
    const ru = await p.locator('body').innerText();
    chk(/^Сегодня · /.test(await p.locator('h1:visible').innerText()) && ru.includes('Вы не в сети') && ru.includes('Позвонить') && ru.includes('Маршрут') && /Сохранено: /.test(ru) && ru.includes('Завтра'), 'in Russian: Сегодня, Вы не в сети, Позвонить, Маршрут, Завтра', ru.slice(0, 400));
    await online(p);
    await phone.addCookies([{ name: 'lang', value: 'en', url: B }]);

    // 4. Sign-out forgets them; with no signal the page shows its usual words only
    since = Date.now(); await p.goto(B + '/account', { waitUntil: 'load' });
    chk((await keptAfter(p, since))?.lang === 'en', 'kept again (in English) before signing out');
    // noted when the form is sent (after the button's own handler, before the next page): already forgotten by the button
    await p.evaluate((k) => window.addEventListener('submit', () => sessionStorage.setItem('atSubmit', localStorage.getItem(k) === null ? 'gone' : 'kept')), KEY);
    await Promise.all([p.waitForURL((u) => u.pathname === '/', { waitUntil: 'load' }), p.locator('main form[action="/auth/signout"]:not(:has(input[name=all])) button').click()]);
    chk(await p.evaluate(() => sessionStorage.getItem('atSubmit')) === 'gone' && await gone(p), 'the Sign out button itself forgets the visits kept on the phone');
    await phone.setOffline(true); await p.reload({ waitUntil: 'load' });
    const gen = await p.locator('body').innerText();
    chk(/No connection/.test(await p.locator('h1:visible').innerText()) && !gen.includes('Kenneth'), 'after sign-out the "No connection" page lists nothing', gen.slice(0, 200));
    await online(p);

    // 5. A client signs in on that phone: nothing is kept, and an old pro list is forgotten
    await p.close(); p = await signIn(phone, em('ken'));
    await p.waitForTimeout(800);
    chk((await kept(p)) === null, 'a client’s account keeps no visits');
    await p.evaluate(([k, P]) => localStorage.setItem(k, JSON.stringify({ v: 1, uid: P, at: Date.now(), lang: 'en', w: {}, days: {} })), [KEY, P]);
    await p.goto(B + '/', { waitUntil: 'load' });
    chk(await gone(p), 'a pro’s list left on the phone is forgotten when a client is signed in');
    await p.goto(B + '/account', { waitUntil: 'load' });
    await Promise.all([p.waitForURL((u) => u.pathname === '/', { waitUntil: 'load' }), p.locator('main form[action="/auth/signout"]:not(:has(input[name=all])) button').first().click()]);

    // 6. The sign-in ends without "Sign out" (cookies gone): the next page forgets the list
    await p.close(); p = await signIn(phone, em('pat'));
    since = Date.now(); await p.goto(B + '/account', { waitUntil: 'load' });
    chk((await keptAfter(p, since))?.uid === P, 'kept after signing in again');
    const saved = JSON.stringify(await kept(p));
    await phone.clearCookies();
    await phone.setOffline(true); await p.reload({ waitUntil: 'load' });
    chk(/No connection/.test(await p.locator('h1:visible').innerText()) && (await kept(p)) === null, 'with the sign-in gone and no signal, the list is not shown and is forgotten');
    await online(p);
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, saved]);
    await p.goto(B + '/', { waitUntil: 'load' });
    chk(await gone(p), 'when the sign-in ends, the next page forgets the list');

    // 7. Another pro's list is not shown to this pro, and a list older than 3 days is not shown
    await p.close(); since = Date.now(); p = await signIn(phone, em('pat'));
    await keptAfter(p, since); // Today (where sign-in lands) has saved this pro's list: now another pro's list is put in its place
    await p.evaluate(([k]) => localStorage.setItem(k, JSON.stringify({ v: 1, uid: 'someone-else', at: Date.now(), lang: 'en', w: { today: 'Today' }, days: {} })), [KEY]);
    await p.goto(B + '/search', { waitUntil: 'load' });
    chk(await gone(p), 'a list another pro left on the phone is forgotten');
    since = Date.now(); await p.goto(B + '/account', { waitUntil: 'load' });
    const old = await keptAfter(p, since); old.at = Date.now() - 4 * 864e5;
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(old)]);
    await p.goto(B + '/search', { waitUntil: 'load' });
    chk(await gone(p), 'a list older than 3 days is forgotten by the next page opened');
    since = Date.now(); await p.goto(B + '/account', { waitUntil: 'load' }); await keptAfter(p, since);
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(old)]);
    await phone.setOffline(true); await p.reload({ waitUntil: 'load' });
    chk(/No connection/.test(await p.locator('h1:visible').innerText()) && (await kept(p)) === null, 'a list older than 3 days is not shown and is forgotten');
    await online(p);

    // 8. An old tab of a pro who signed out does not forget the list of the pro signed in on that phone now; and Today
    // never puts an older list over a newer one
    since = Date.now(); await p.goto(B + '/account', { waitUntil: 'load' }); await keptAfter(p, since);
    const t2 = await phone.newPage(); await t2.goto(B + '/account', { waitUntil: 'load' });
    await Promise.all([t2.waitForURL((u) => u.pathname === '/', { waitUntil: 'load' }), t2.locator('main form[action="/auth/signout"]:not(:has(input[name=all])) button').click()]);
    await t2.close();
    since = Date.now(); const o = await signIn(phone, em('olga'));
    const ol = (await keptAfter(o, since))?.uid;
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(600);
    chk(ol && ol !== P && (await kept(o))?.uid === ol, 'an old tab of the pro who signed out does not forget the list of the pro signed in now', JSON.stringify({ ol, now: (await kept(o))?.uid }));
    const cur = await kept(o);
    await o.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ...cur, at: Date.now() + 60000, mark: 'newer' })]);
    await o.reload({ waitUntil: 'load' }); await o.waitForTimeout(1500);
    const now = await kept(o); chk(now?.mark === 'newer', 'Today does not put an older list over a newer one', JSON.stringify({ was: cur?.uid, now: now && { uid: now.uid, at: now.at, mark: now.mark }, page: new URL(o.url()).pathname, signedIn: (await phone.cookies()).some((c) => /-auth-token/.test(c.name) && c.value) }));
    await o.evaluate((k) => localStorage.removeItem(k), KEY);
    await phone.close();

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    console.log('passed', ok);
  } catch (e) { console.log('FAIL', e.message); if (errs.length) console.log('page errors:', errs.join(' | ')); process.exitCode = 1; }
  await b.close();
})();
