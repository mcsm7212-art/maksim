// Run after signup-flow.cjs (uses its data: pro Max, solo@test.local, the $2,400 water heater photo).
// Request from a work photo: the photo's job is chosen, its price kept; client and pro see the photo in the order.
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
  const c = await user(b, 'photoask@test.local', 'Paula Ask', true);
  await c.goto(B + '/pro/max'); await c.locator('.works .work').first().click(); await c.waitForSelector('.phv');
  await c.screenshot({ path: __dirname + '/out-ask-viewer-phone.png' });
  await c.locator('.phv-ask').click(); await c.waitForURL(/\/book\?/);
  const opt = await c.locator('select[name=svc] option:checked').textContent();
  chk(opt.startsWith('📷 ') && opt.includes('$2,400'), 'chosen option is the photo job: ' + opt);
  await c.locator('.refwork').scrollIntoViewIfNeeded(); await c.screenshot({ path: __dirname + '/out-ask-book-phone.png' });
  await c.locator('.day:not([disabled])').first().click(); await c.locator('.tbtn label').first().click();
  await c.fill('input[name=address]', '100 Main St, Redwood City');
  await c.click('button:has-text("Send booking request")'); await c.waitForURL(/orders\/[0-9a-f-]{36}/);
  const oid = c.url().match(/orders\/([0-9a-f-]{36})/)[1];
  const row = sql(`select coalesce(ref_photo_id::text,'none')||'|'||price_estimate||'|'||service_id from bookings where id='${oid}'`);
  chk(!row.startsWith('none') && /\|2400(\.00)?\|/.test(row), 'booking keeps the photo and its price: ' + row);
  const cTxt = await c.locator('.refwork').textContent();
  chk(cTxt.includes('50-gallon water heater replacement') && cTxt.includes('$2,400'), 'client order shows the photo job');
  chk((await c.locator('h1').first().textContent()).includes('50-gallon'), 'order title is the photo job');
  await c.screenshot({ path: __dirname + '/out-ask-order-client.png', fullPage: true });
  // a booking that points at another pro's photo keeps no photo
  const other = sql("select id from pro_photos where pro_id<>(select id from pros where slug='max') limit 1");
  if (other) { const m = sql("select id from pros where slug='max'"); const cl = sql("select id from auth.users where email='photoask@test.local'");
    const r = sql(`insert into bookings (client_id, pro_id, chosen_by, status, ref_photo_id) values ('${cl}','${m}','client','requested','${other}') returning coalesce(ref_photo_id::text,'none')`);
    chk(r.split('\n')[0] === 'none', 'another pro\'s photo is dropped'); }
  const pro = await user(b, 'solo@test.local', null, true);
  await pro.goto(B + '/orders/' + oid); const pTxt = await pro.locator('.refwork').textContent();
  chk(pTxt.includes('The client wants a job like this one from your photos') && pTxt.includes('$2,400'), 'pro sees the photo in the order');
  await pro.screenshot({ path: __dirname + '/out-ask-order-pro.png', fullPage: true });
  console.log('passed', ok); await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
