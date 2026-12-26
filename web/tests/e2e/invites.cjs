// Company team invites (run after signup-flow.cjs, on the local copy only).
// Checks the fixes from the invite review: no self-joining or license borrowing, owner-only manager invites
// for one email with the owner's approval, clear messages for every kind of link, moving to another team.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = process.env.BASE || 'http://localhost:3100';
const MAIL=process.env.MAIL||'http://127.0.0.1:54324'; // the mail of the test copy (another copy: its own port, and PGDATABASE for its database)
const PG = 'PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres';
const sql = (q) => execSync(`${PG} -tAc "${q.replace(/"/g, '\\"')}"`).toString().trim();
// Run a query as a signed-in user (row security on), like a request through the public API would.
const sqlAs = (id, q) => {
  try {
    const out = execSync(`${PG} -v ON_ERROR_STOP=1 -tAq`, { input: `begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true) is null; ${q}; commit;`, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim().split('\n');
    return { ok: true, out: out[out.length - 1] };
  } catch (e) { return { ok: false, err: String(e.stderr) }; }
};
const IMG = (n) => (process.env.IMG_DIR || __dirname) + '/' + n + '.jpg';
const errs = [];
async function code(email) {
  for (let i = 0; i < 30; i++) {
    const r = await (await fetch(MAIL+'/api/v1/search?query=to:' + encodeURIComponent(email))).json();
    if (r.messages && r.messages.length) { const m = await (await fetch(MAIL+'/api/v1/message/' + r.messages[0].ID)).json(); const c = (m.Text || m.HTML).match(/\b(\d{6})\b/); if (c) return c[1]; }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error('no mail for ' + email);
}
async function user(b, email, name) {
  const c = await b.newContext({ viewport: { width: 1200, height: 900 } }); const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(email + ' ' + p.url() + ' ' + e.message.slice(0, 160)));
  await p.goto(B + '/login'); await p.fill('input[type=email]', email); await p.click('button:has-text("Send code")');
  await p.waitForSelector('input[autocomplete=one-time-code]'); await p.fill('input[autocomplete=one-time-code]', await code(email)); // 6 digits sign in by themselves
  await p.waitForURL(/account/);
  // Sign-in no longer asks a name (it is asked where needed): give the test person one, like they would later.
  if (name) { sql(`update profiles set full_name='${name}' where id=(select id from auth.users where email='${email}')`); await p.reload(); }
  return p;
}
const main = async (p) => (await p.locator('main').innerText()).replace(/\s+/g, ' ');

(async () => {
  const b = await chromium.launch(); let ok = 0;
  const chk = (c, m, info) => { if (!c) throw new Error(m + (info ? ' :: ' + String(info).slice(0, 300) : '')); ok++; console.log('✓', m); };
  const R = Date.now().toString(36); const em = (n) => `${n}-${R}@test.local`;
  const uid = (n) => sql(`select id from auth.users where email='${em(n)}'`);
  try {
    // two companies with owners, an independent pro (Ivan), a client (Cara), a future manager (Mia)
    const olga = await user(b, em('olga'), 'Olga Owner'); const bob = await user(b, em('bob'), 'Bob Owner');
    sql(`insert into companies (slug, name, trade, accent, base_theme, status, owner_id) values ('alpha-${R}','Alpha Plumbing','plumbing','#2F6FDB','dark','verified','${uid('olga')}'),('bravo-${R}','Bravo Rooter','plumbing','#C6362D','dark','verified','${uid('bob')}')`);
    const A = sql(`select id from companies where slug='alpha-${R}'`), Bc = sql(`select id from companies where slug='bravo-${R}'`);
    // both are verified with a license NovaFides checked: technicians join only such a company (0071)
    sql(`update companies set license_no='1000001' where id='${Bc}'`); sql(`update companies set license_no='1000002' where id='${A}'`);
    sql(`insert into company_members (company_id, profile_id, role) values ('${A}','${uid('olga')}','owner'),('${Bc}','${uid('bob')}','owner')`);
    sql(`update profiles set role='company' where id in ('${uid('olga')}','${uid('bob')}')`);
    const inv = (co, role, extra = '') => sql(`insert into company_invites (company_id, role${extra ? ', email' : ''}) values ('${co}', '${role}'${extra ? `, '${extra}'` : ''}) returning code`).split('\n')[0];
    const ivan = await user(b, em('ivan'), 'Ivan Solo');
    sql(`insert into pros (id, slug, display_name, trade, status) values ('${uid('ivan')}', 'ivan-${R}', 'Ivan Solo', 'plumbing', 'verified')`);
    sql(`update profiles set role='pro' where id='${uid('ivan')}'`);
    const cara = await user(b, em('cara'), 'Cara Client');

    // 1. Nobody joins a company on their own (that would also lend them the company's license).
    chk(!sqlAs(uid('ivan'), `update pros set company_id='${A}' where id='${uid('ivan')}'`).ok, 'a pro cannot put a company on their own profile');
    chk(!sqlAs(uid('ivan'), `insert into company_members (company_id, profile_id, role) values ('${A}','${uid('ivan')}','technician')`).ok, 'a pro cannot add themself to a team');
    chk(!sqlAs(uid('cara'), `insert into pros (id, slug, display_name, trade, status, company_id) values ('${uid('cara')}','cara-${R}','Cara Client','plumbing','pending','${A}')`).ok, 'a new profile cannot start inside a company');
    chk(sql(`select count(*) from company_members where profile_id in ('${uid('ivan')}','${uid('cara')}')`) === '0', 'no team rows were made');
    // reading companies and teams still works for everyone (no policy loops)
    chk(['ivan', 'cara', 'olga'].every((n) => sqlAs(uid(n), 'select count(*) from companies c left join company_members m on m.company_id = c.id').ok), 'companies and teams can be read');

    // 2. Links that cannot be used say why, and the sign-up form does not join (or borrow a license) with them.
    const old = inv(A, 'technician'); sql(`update company_invites set expires_at = now() - interval '1 day' where code='${old}'`);
    await cara.goto(B + '/invite/' + old); let t = await main(cara);
    chk(/This invite link has expired/.test(t) && /14 days/.test(t) && /Alpha Plumbing/.test(t), 'expired link: says it expired, links work 14 days, ask Alpha', t);
    await cara.goto(B + '/invite/nosuchcode' + R); t = await main(cara);
    chk(/does not exist/.test(t), 'made-up link: says it does not exist', t);
    await cara.goto(B + '/join/pro?invite=' + old); t = await main(cara);
    chk(/cannot be used/.test(t) && await cara.locator('input[name=invite]').count() === 0 && !/You are joining/.test(t), 'sign-up with an expired link: reason shown, form signs up alone', t);
    // a forged link in the form is refused by the server before anything is saved
    const used = inv(A, 'technician'); sql(`update company_invites set used_by='${uid('olga')}' where code='${used}'`);
    await cara.goto(B + '/join/pro');
    await cara.fill('input[name=name]', 'Cara Client'); await cara.click('.trade-pick label:has(input[value=plumbing])'); await cara.setInputFiles('.figfield input[type=file]', IMG('face'));
    await cara.waitForFunction(() => (document.querySelector('input[name=photo_override]')?.value || '').length > 5, null, { timeout: 90000 });
    await cara.check('input[name=agree]');
    await cara.evaluate((c) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = 'invite'; i.value = c; document.querySelector('input[name=agree]').closest('form').appendChild(i); }, used);
    await cara.click('button:has-text("Create my profile")'); await cara.waitForSelector('.err', { timeout: 20000 });
    chk(/cannot be used any more/.test(await cara.locator('.err').first().textContent()) && sql(`select count(*) from pros where id='${uid('cara')}'`) === '0', 'forged used link in the sign-up form: refused, no profile saved');

    // 3. An independent pro joins Alpha with a link; the link then reads "already on the team".
    const a1 = inv(A, 'technician');
    await ivan.goto(B + '/invite/' + a1); t = await main(ivan);
    chk(/Join Alpha Plumbing as a technician/.test(t) && !/You are on the/.test(t), 'pro opens Alpha link: join as technician, no move warning', t);
    await ivan.click('button:has-text("Join the team")'); await ivan.waitForURL(/joined=team/); t = await main(ivan);
    chk(/You joined Alpha Plumbing as a technician/.test(t), 'after joining: "You joined Alpha Plumbing as a technician"', t);
    chk(sql(`select c.slug from pros p join companies c on c.id=p.company_id where p.id='${uid('ivan')}'`) === `alpha-${R}`, 'profile now shows Alpha');
    chk(sql(`select count(*) from notifications where user_id='${uid('olga')}' and body like 'Ivan Solo joined the Alpha Plumbing team%'`) === '1', 'Alpha owner is told Ivan joined');
    await ivan.goto(B + '/invite/' + a1); t = await main(ivan);
    chk(/already on the Alpha Plumbing team/.test(t), 'same link again: "already on the team"', t);
    const a2 = inv(A, 'technician'); await cara.goto(B + '/invite/' + a1); t = await main(cara);
    chk(/already used/.test(t), 'someone else opens a used link: "already used"', t);
    // the owner opens their own link
    await olga.goto(B + '/invite/' + a2); t = await main(olga);
    chk(/your own team/.test(t) && /Send it to the person/.test(t), 'owner opens own link: "send it to the person"', t);
    // one account works in one company office: the owner of Alpha cannot join Bravo
    const bo = inv(Bc, 'technician'); await olga.goto(B + '/invite/' + bo); t = await main(olga);
    chk(/already in another company office/.test(t) && await olga.locator('button:has-text("Join")').count() === 0, 'owner of Alpha opens a Bravo link: "already in another company office", no button', t);

    // 4. Moving to Bravo: warned, the old team is left the usual way (its office told, open visits back to it).
    //    His Alpha visit was booked while Alpha was checked. Then Alpha's license is being checked again, so Ivan has no
    //    license to work under: his water heater job waits for one, and joining Bravo (license checked) switches it on.
    const bk = sql(`insert into bookings (client_id, pro_id, company_id, service_id, starts_at, status, address) values ('${uid('cara')}','${uid('ivan')}','${A}','faucet-replacement', now() + interval '3 days', 'confirmed', '1 Test St') returning id`).split('\n')[0];
    sql(`insert into pro_services (pro_id, service_id, price, active, needs_approval) values ('${uid('ivan')}','tank-water-heater-replacement',2400,false,true)`);
    chk(sql(`select company_id from bookings where id='${bk}'`) === A, 'his visit was booked as an Alpha job');
    sql(`update companies set status='pending' where id='${A}'`);
    chk(sql(`select coalesce(pro_license_no('${uid('ivan')}'),'none')`) === 'none', 'while Alpha is being checked again, Ivan has no license to work under');
    const b1 = inv(Bc, 'technician');
    await ivan.goto(B + '/invite/' + b1); t = await main(ivan);
    chk(/You are on the Alpha Plumbing team now/.test(t) && await ivan.locator('button:has-text("Leave Alpha Plumbing and join Bravo Rooter")').count() === 1, 'Bravo link: warns about leaving Alpha, button says so', t);
    await ivan.click('button:has-text("Leave Alpha Plumbing and join Bravo Rooter")'); await ivan.waitForURL(/joined=team/);
    chk(sql(`select string_agg(c.slug, ',') from company_members m join companies c on c.id=m.company_id where m.profile_id='${uid('ivan')}'`) === `bravo-${R}`, 'Ivan is only on Bravo now');
    chk(sql(`select c.slug from pros p join companies c on c.id=p.company_id where p.id='${uid('ivan')}'`) === `bravo-${R}`, 'profile shows Bravo');
    chk(sql(`select coalesce(pro_id::text,'none')||'|'||status from bookings where id='${bk}'`) === 'none|assigning', 'his open Alpha visit went back to the Alpha office');
    chk(sql(`select active||'|'||needs_approval from pro_services where pro_id='${uid('ivan')}' and service_id='tank-water-heater-replacement'`) === 'true|false', 'joining licensed Bravo switched on his job that waited for a license');
    chk(sql(`select count(*) from notifications where user_id='${uid('olga')}' and body like 'Ivan Solo left the Alpha Plumbing team%'`) === '1', 'Alpha owner is told he left');
    sql(`update companies set status='verified' where id='${A}'`);

    // 5. Manager invites: owner only, for one email, the owner approves.
    await olga.goto(B + '/business/team');
    chk(await olga.locator('summary:has-text("Invite an office manager")').count() === 1 && await olga.locator('button:has-text("New manager invite")').count() === 0, 'owner sees "Invite an office manager" (with an email), no blank manager link');
    await olga.click('summary:has-text("Invite an office manager")'); await olga.fill('input[name=email]', em('mia').toUpperCase()); await olga.click('button:has-text("Create the manager invite")');
    await olga.waitForTimeout(800); await olga.goto(B + '/business/team');
    const m1 = sql(`select code from company_invites where company_id='${A}' and role='manager'`);
    chk(m1 && sql(`select email from company_invites where code='${m1}'`) === em('mia'), 'manager invite saved for that one email (lower case)');
    chk((await main(olga)).includes('only for ' + em('mia')), 'office shows who the manager link is for');
    chk(!sqlAs(uid('ivan'), `insert into company_invites (company_id, role, email) values ('${Bc}','manager','x@test.local')`).ok, 'a technician cannot make a manager invite');
    chk(!sqlAs(uid('olga'), `insert into company_invites (company_id, role) values ('${A}','manager')`).ok, 'a manager invite without an email is refused');
    // the wrong person
    await cara.goto(B + '/invite/' + m1); t = await main(cara);
    chk(/for another email/.test(t) && await cara.locator('button:has-text("Accept")').count() === 0, 'another email opens it: "made for another email", no button', t);
    // the right person, no pro profile needed
    const mia = await user(b, em('mia'), 'Mia Manager');
    await mia.goto(B + '/invite/' + m1); t = await main(mia);
    chk(/Join Alpha Plumbing as an office manager/.test(t) && /do not need a pro profile/.test(t) && !/join\/pro/.test(mia.url()), 'invited email: manager page, no pro profile needed', t);
    await mia.click('button:has-text("Accept and send to the owner")'); await mia.waitForURL(/joined=wait/); t = await main(mia);
    chk(/The owner approves it/.test(t), 'after accepting: waits for the owner', t);
    chk(sql(`select count(*) from company_members where profile_id='${uid('mia')}'`) === '0', 'no office access before approval');
    await mia.goto(B + '/invite/' + m1); chk(/Waiting for the owner of Alpha Plumbing/.test(await main(mia)), 'link again: "waiting for the owner"');
    chk(sql(`select count(*) from notifications where user_id='${uid('olga')}' and body like 'Mia Manager accepted your manager invite to Alpha Plumbing%'`) === '1', 'owner is told to approve');
    await olga.goto(B + '/business'); chk(/Managers waiting for your answer: 1/.test(await main(olga)), 'the office page says a manager waits for the owner (Team page)');
    await olga.goto(B + '/business/team'); t = await main(olga);
    chk(/Mia Manager/.test(t) && /waits for your answer/.test(t), 'office shows Mia waiting with Approve / Decline', t);
    await olga.click('.wait-mgr button:has-text("Approve")'); await olga.waitForURL(/manager=yes/);
    chk(sql(`select role from company_members where profile_id='${uid('mia')}' and company_id='${A}'`) === 'manager', 'approved: Mia is a manager');
    await mia.goto(B + '/business'); chk(/business/.test(mia.url()) && /Alpha Plumbing/.test(await main(mia)), 'Mia opens the office');
    await mia.goto(B + '/business/team'); chk(/Mia Manager/.test(await main(mia)) && await mia.locator('summary:has-text("Invite an office manager")').count() === 0, 'a manager does not see "Invite an office manager"');
    chk(!sqlAs(uid('mia'), `insert into company_invites (company_id, role, email) values ('${A}','manager','y@test.local')`).ok, 'a manager cannot make a manager invite through the API');
    // a manager cannot take the owner off the team behind the site's back
    sqlAs(uid('mia'), `delete from company_members where company_id='${A}' and profile_id='${uid('olga')}'`);
    chk(sql(`select count(*) from company_members where company_id='${A}' and profile_id='${uid('olga')}'`) === '1', 'a manager cannot delete the owner from the team');
    // declined manager
    const m2 = inv(Bc, 'manager', em('cara'));
    await cara.goto(B + '/invite/' + m2); await cara.click('button:has-text("Accept and send to the owner")'); await cara.waitForURL(/joined=wait/);
    await bob.goto(B + '/business/team'); await bob.click('.wait-mgr button:has-text("Decline")'); await bob.waitForURL(/manager=no/);
    chk(sql(`select count(*) from company_members where profile_id='${uid('cara')}'`) === '0' && sql(`select count(*) from notifications where user_id='${uid('cara')}' and body like 'The owner of Bravo Rooter declined%'`) === '1', 'declined: no access, Cara is told');
    // after Codex's review: staff cannot hand the company to someone else; managers do not see manager invites
    // (the company page is the owner's: a manager's change touches no row, whether the database says so or not)
    const had = sql(`select owner_id||'|'||coalesce(about,'')||'|'||name from companies where id='${A}'`);
    sqlAs(uid('mia'), `update companies set owner_id='${uid('mia')}' where id='${A}'`); sqlAs(uid('mia'), `update companies set about='Taken over', name='Mia Plumbing' where id='${A}'`);
    chk(had.startsWith(uid('olga')) && sql(`select owner_id||'|'||coalesce(about,'')||'|'||name from companies where id='${A}'`) === had, 'a manager cannot change who owns the company, nor its page');
    chk(sqlAs(uid('mia'), `select count(*) from company_invites where company_id='${A}' and role='manager'`).out === '0' && sqlAs(uid('olga'), `select count(*) from company_invites where company_id='${A}' and role='manager'`).out === '1', 'manager invites (with emails) are seen by the owner only');
    let twoTeams = true; try { sql(`insert into company_members (company_id, profile_id, role) values ('${A}','${uid('ivan')}','technician')`); } catch { twoTeams = false; }
    chk(!twoTeams, 'the database keeps a technician on one team only');
    // a manager leaves the office (no pro profile needed)
    await mia.goto(B + '/business/team'); await mia.click('summary:has-text("Leave Alpha Plumbing")'); await mia.click('button:has-text("Leave the company")');
    await mia.waitForURL(/left=office/);
    chk(sql(`select count(*) from company_members where profile_id='${uid('mia')}'`) === '0' && sql(`select count(*) from notifications where user_id='${uid('olga')}' and body like 'Mia Manager left the Alpha Plumbing team%'`) === '1', 'a manager leaves the office; the owner is told');
    // one office per person: accepted manager invites from both companies, only the first approval works
    const pa = inv(A, 'manager', em('pat')), pb = inv(Bc, 'manager', em('pat'));
    const pat = await user(b, em('pat'), 'Pat Office');
    for (const c of [pa, pb]) { await pat.goto(B + '/invite/' + c); await pat.click('button:has-text("Accept and send to the owner")'); await pat.waitForURL(/joined=wait/); }
    await olga.goto(B + '/business/team'); await olga.click('.wait-mgr:has-text("Pat Office") button:has-text("Approve")'); await olga.waitForURL(/manager=yes/);
    await bob.goto(B + '/business/team'); await bob.click('.wait-mgr:has-text("Pat Office") button:has-text("Approve")'); await bob.waitForSelector('.err');
    chk(/already works in another company office/.test(await main(bob)) && sql(`select string_agg(role, ',') from company_members where profile_id='${uid('pat')}'`) === 'manager', 'second approval refused: Pat manages one office only', await main(bob));

    // 6. Technicians join only once NovaFides has checked the company's license: while Alpha is being checked again,
    //    the office makes no technician links and a link made before says why (nobody joins, no sign-up with it).
    const a3 = inv(A, 'technician');
    sql(`update companies set status='pending' where id='${A}'`);
    chk(!sqlAs(uid('olga'), `insert into company_invites (company_id, role) values ('${A}','technician')`).ok, 'while the license is being checked, the office cannot make a technician link');
    await olga.goto(B + '/business/team'); t = await main(olga);
    chk(/You can invite technicians after NovaFides checks your CSLB license/.test(t) && await olga.locator('button:has-text("New technician invite")').count() === 0
      && await olga.locator('summary:has-text("Add a technician")').count() === 0, 'the office page says technicians come after the license check: no link button, no "Add a technician"', t);
    chk(!t.includes('/invite/' + a3) && !t.includes('/invite/' + a2), 'technician links made before are not offered while the license is being checked', t);
    const nina = await user(b, em('nina'), 'Nina Newtech');
    await nina.goto(B + '/invite/' + a3); t = await main(nina);
    chk(/This company is still being checked/.test(t) && /after NovaFides checks its CSLB license/.test(t) && !/join\/pro/.test(nina.url()), 'a link from a company being checked: "still being checked", no sign-up form', t);
    await nina.goto(B + '/join/pro?invite=' + a3); t = await main(nina);
    chk(/Technicians join Alpha Plumbing after NovaFides checks its CSLB license/.test(t) && await nina.locator('input[name=invite]').count() === 0, 'sign-up with that link: the exact reason ("after NovaFides checks its CSLB license") is shown, the form signs up alone', t);
    sql(`update companies set status='verified' where id='${A}'`);
    await olga.goto(B + '/business/team'); t = await main(olga);
    chk(t.includes('/invite/' + a3) && await olga.locator('summary:has-text("Add a technician")').count() === 1, 'once checked again the office sees its technician links and "Add a technician" again', t);
    // 7. Once checked again: a person without a pro profile with a technician link goes to the sign-up form and joins at the end.
    await nina.goto(B + '/invite/' + a3); await nina.waitForURL(/join\/pro\?invite/); t = await main(nina);
    chk(/You are joining/.test(t) && /Alpha Plumbing/.test(t) && await nina.locator('input[name=invite]').count() === 1, 'new technician: sign-up form says "You are joining Alpha Plumbing"', t);
    await nina.fill('input[name=name]', 'Nina Newtech'); await nina.click('.trade-pick label:has(input[value=plumbing])'); await nina.setInputFiles('.figfield input[type=file]', IMG('face'));
    await nina.waitForFunction(() => (document.querySelector('input[name=photo_override]')?.value || '').length > 5, null, { timeout: 90000 });
    await nina.check('input[name=svc_faucet-replacement]'); await nina.check('input[name=agree]'); await nina.click('button:has-text("Create my profile")');
    await nina.waitForURL(/joined=team/, { timeout: 30000 }); t = await main(nina);
    chk(/You joined Alpha Plumbing as a technician/.test(t), 'after sign-up: "You joined Alpha Plumbing as a technician"', t);
    chk(sql(`select c.slug from pros p join companies c on c.id=p.company_id where p.id='${uid('nina')}'`) === `alpha-${R}`, 'Nina is on Alpha');
    await nina.screenshot({ path: __dirname + '/out-invite-joined.png' });
  } finally { await b.close(); }
  if (errs.length) { console.log('page errors:\n' + errs.join('\n')); process.exit(1); }
  console.log('passed ' + ok);
})().catch((e) => { console.log('FAIL', e.message.slice(0, 600)); process.exit(1); });
