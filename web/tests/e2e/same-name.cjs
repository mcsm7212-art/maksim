// Two new pros (and two companies) with the same name, both still waiting for the admin check.
// Waiting profiles are hidden from other people, so the page address check could not see the first one and the
// second sign-up failed with "duplicate key value violates unique constraint pros_slug_key". Also: accents in a
// name are dropped from the address ("José Peña" -> /pro/jose-pena). The pro's dashboard tells the truth about
// who can see the page: waiting, not approved, verified. Local test database only.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = process.env.BASE || 'http://localhost:3100';
const MAIL=process.env.MAIL||'http://127.0.0.1:54324'; // the mail of the test copy (another copy: its own port, and PGDATABASE for its database)
const sql = (q) => execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres -tAc "${q}"`).toString().trim();
const RUN = Date.now().toString(36).slice(-5);
async function code(email, after) {
  for (let i = 0; i < 40; i++) {
    const r = await (await fetch(MAIL+'/api/v1/search?query=to:' + encodeURIComponent(email))).json();
    const l = (r.messages || []).filter((m) => new Date(m.Created).getTime() >= after - 2000);
    if (l.length) { const m = await (await fetch(MAIL+'/api/v1/message/' + l[0].ID)).json(); const c = (m.Text || m.HTML).match(/\b(\d{6})\b/); if (c) return c[1]; }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('no code for ' + email);
}
async function signIn(b, email, name, next) {
  const c = await b.newContext({ viewport: { width: 1200, height: 900 } }); const p = await c.newPage();
  await p.goto(B + '/login?next=' + next); await p.fill('input[type=email]', email);
  const t0 = Date.now(); await p.click('button:has-text("Send code")'); await p.waitForSelector('input[autocomplete=one-time-code]');
  await p.fill('input[autocomplete=one-time-code]', await code(email, t0)); await p.waitForURL((u) => u.pathname.startsWith(next)); // 6 digits sign in by themselves
  // Sign-in no longer asks a name: the pro form asks it, so the test types it there.
  if (await p.locator('input[name=name]').count()) await p.fill('input[name=name]', name);
  return p;
}
async function newPro(b, name, tag, keep) {
  const p = await signIn(b, `same-${tag}-${RUN}@test.local`, name, '/join/pro');
  await p.waitForSelector('.submit-wrap button'); await p.click('.trade-pick label:has(input[value=plumbing])'); await p.check('input[name=agree]'); await p.click('.submit-wrap button');
  await p.waitForURL(/\/account/, { timeout: 30000 }).catch(async () => { throw new Error('pro ' + tag + ' stayed on the form: ' + (await p.$$eval('[role=alert]', (x) => x.map((e) => e.innerText).join(' | ')))); });
  if (keep) return p;
  await p.context().close();
}
async function newCompany(b, name, tag) {
  const p = await signIn(b, `samec-${tag}-${RUN}@test.local`, 'Owner ' + tag, '/join/company');
  await p.fill('input[name=name]', name); await p.selectOption('select[name=trade]', 'plumbing'); await p.fill('input[name=license]', String(1046000 + tag.charCodeAt(0))); await p.check('input[name=agree]');
  await p.click('form button.btn:not(.ghost):not([type=button])');
  await p.waitForURL(/\/business/, { timeout: 30000 }).catch(async () => { throw new Error('company ' + tag + ' stayed on the form: ' + (await p.$$eval('[role=alert]', (x) => x.map((e) => e.innerText).join(' | ')))); });
  await p.context().close();
}
(async () => {
  const b = await chromium.launch(); let ok = 0; const chk = (c, m) => { if (!c) throw new Error(m); ok++; console.log('✓', m); };
  try {
    const name = `Jose Garcia ${RUN}`;
    await newPro(b, name, 'a'); await newPro(b, name, 'b');
    const slugs = sql(`select slug from pros where display_name='${name}' order by created_at`).split('\n').filter(Boolean);
    chk(slugs.length === 2 && slugs[0] !== slugs[1], `two waiting pros named "${name}" both signed up (${slugs.join(', ')})`);
    const p = await newPro(b, `José Peña ${RUN}`, 'c', true);
    chk(sql(`select slug from pros where display_name='José Peña ${RUN}'`) === `jose-pena-${RUN}`, 'accents are dropped from the page address (jose-pena-…)');
    // A new profile is shown to clients right away with a "New · not checked yet" label; a not approved one is hidden.
    const desk = async (st, take = true) => { sql(`update pros set status='${st}', accepting=${take} where display_name='José Peña ${RUN}'`); await p.goto(B + '/account'); return (await p.locator('.desk-acc-t .mu').first().innerText()).trim(); };
    chk(/^Clients can book you.*shows “New · not checked yet” until our check/.test(await desk('pending')), 'new pro: "Clients can book you… your page shows New · not checked yet"');
    chk(/^Until you turn it back on\. New clients see “not taking new jobs” and can only write/.test(await desk('pending', false)), 'new pro who paused jobs: "Until you turn it back on. New clients see “not taking new jobs”…"');
    // a stopped or refused pro has no switch for taking jobs: the note says first that clients do not see the page
    sql(`update pros set status='suspended' where display_name='José Peña ${RUN}'`); await p.goto(B + '/account');
    chk(/^Clients do not see your page now/.test((await p.locator('#check').innerText()).trim()), 'not approved pro: "Clients do not see your page now"');
    chk(/^Clients can book you/.test(await desk('verified')), 'verified pro: "Clients can book you"');
    chk(/^Until you turn it back on\. New clients see “not taking new jobs” and can only write/.test(await desk('verified', false)), 'verified pro who paused jobs: "Until you turn it back on. New clients see “not taking new jobs”…"');
    await p.goto(B + '/join');
    chk(/No CSLB license yet\? You can take a job if its full price is under \$1,000 \(labor, materials and everything else\), it needs no permit, it is not part of a bigger job, and you hire no workers\./.test(await p.locator('main').innerText()), '/join states the $1,000 rule with all costs, no permit, no bigger job, no workers');
    await p.context().close();
    const co = `Bay Same Plumbing ${RUN}`;
    await newCompany(b, co, 'a'); await newCompany(b, co, 'b');
    chk(sql(`select count(distinct slug) from companies where name='${co}'`) === '2', 'two waiting companies with the same name both registered');
    console.log('passed', ok);
  } catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
  await b.close();
})();
