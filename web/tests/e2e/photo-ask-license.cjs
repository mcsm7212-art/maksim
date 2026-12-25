// Run after signup-flow.cjs. California rule: an unlicensed pro cannot be booked for a $1,000+ or permit job from a photo.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const B = process.env.BASE || 'http://localhost:3100';
const MAIL=process.env.MAIL||'http://127.0.0.1:54324'; // the mail of the test copy (another copy: its own port, and PGDATABASE for its database)
const sql = (q) => execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres -tAc "${q}"`).toString().trim();
async function code(email){for(let i=0;i<30;i++){const r=await (await fetch(MAIL+'/api/v1/search?query=to:'+encodeURIComponent(email))).json();
  if(r.messages&&r.messages.length){const m=await (await fetch(MAIL+'/api/v1/message/'+r.messages[0].ID)).json();const c=(m.Text||m.HTML).match(/\b(\d{6})\b/);if(c)return c[1]}await new Promise(r=>setTimeout(r,500))}throw new Error('no mail for '+email)}
async function user(b,email,name,mobile){const c=await b.newContext(mobile?{...devices['iPhone 13']}:{viewport:{width:1200,height:900}});const p=await c.newPage();
  await p.goto(B+'/login');await p.fill('input[type=email]',email);await p.click('button:has-text("Send code")');
  await p.waitForSelector('input[autocomplete=one-time-code]');await p.fill('input[autocomplete=one-time-code]',await code(email));await p.waitForURL(/account/);
  if(name){sql(`update profiles set full_name='${name}' where id=(select id from auth.users where email='${email}')`);await p.reload()}return p}
(async () => {
  const b = await chromium.launch(); let ok = 0; const chk = (c, m) => { if (!c) throw new Error(m); ok++; console.log('✓', m); };
  const maxId = sql("select id from pros where slug='max'");
  const was = sql(`select license_status from pros where id='${maxId}'`);
  sql(`update pros set license_status='none' where id='${maxId}'`);
  try {
    const c = await user(b, 'licask@test.local', 'Lena Lic', true);
    await c.goto(B + '/pro/max'); await c.locator('.works .work').first().click(); await c.waitForSelector('.phv');
    chk(await c.locator('.phv-ask').count() === 0 && await c.locator('.phv-lic').count() === 1, 'unlicensed pro: $2,400 photo shows the license note, no ask button');
    await c.screenshot({ path: __dirname + '/out-lic-viewer.png' });
    const ph = sql(`select id from pro_photos where pro_id='${maxId}' and price=2400 limit 1`);
    await c.goto(`${B}/book?pro=max&ref=photo:${ph}&svc=tank-water-heater-replacement`);
    chk(await c.locator('.lic-block').count() === 1, 'request page shows the license note');
    chk(await c.locator('select[name=svc]').inputValue() === '', 'the license job is not chosen');
    chk(await c.locator('select[name=svc] option[value="tank-water-heater-replacement"]').count() === 0, 'the license job is not offered');
    await c.screenshot({ path: __dirname + '/out-lic-book.png' });
    // a forged option is refused by the server
    await c.evaluate(() => { const s = document.querySelector('select[name=svc]'); const o = new Option('x', 'tank-water-heater-replacement'); s.add(o); s.value = 'tank-water-heater-replacement'; });
    await c.locator('.day:not([disabled])').first().click(); await c.locator('.tbtn label').first().click();
    await c.fill('input[name=address]', '100 Main St, Redwood City'); await c.click('button:has-text("Send booking request")');
    await c.waitForSelector('.err', { timeout: 15000 });
    chk(/CSLB/.test(await c.locator('.err').textContent()), 'server refuses a license job for an unlicensed pro');
    chk(sql(`select count(*) from bookings where client_id=(select id from auth.users where email='licask@test.local')`) === '0', 'no booking saved');
    // the pro's own form warns
    const pro = await user(b, 'solo@test.local', null, false);
    await pro.goto(B + '/account'); await pro.locator('details.desk-photos > summary').click(); await pro.locator('.pd-edit > summary').first().click();
    chk(await pro.locator('.pd-form .note').count() >= 1, 'photo form warns the unlicensed pro');
    await pro.locator('.pd-edit').first().screenshot({ path: __dirname + '/out-lic-form.png' });
  } finally { sql(`update pros set license_status='${was}' where id='${maxId}'`); }
  // licensed again: ask button is back
  const v = await b.newPage(); await v.goto(B + '/pro/max'); await v.locator('.works .work').first().click(); await v.waitForSelector('.phv');
  chk(await v.locator('.phv-ask').count() === 1, 'licensed pro: ask button back');
  console.log('passed', ok); await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
