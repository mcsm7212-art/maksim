const {chromium,devices}=require('playwright');const {execSync}=require('child_process');
const B=process.env.BASE||'http://localhost:3100',D=__dirname+'/out-';const errs=[];
const MAIL=process.env.MAIL||'http://127.0.0.1:54324'; // the mail of the test copy (another copy: its own port, and PGDATABASE for its database)
const sql=q=>execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres -tAc "${q}"`).toString().trim();
async function code(email){for(let i=0;i<20;i++){const r=await (await fetch(MAIL+'/api/v1/search?query=to:'+encodeURIComponent(email))).json();
  if(r.messages&&r.messages.length){const m=await (await fetch(MAIL+'/api/v1/message/'+r.messages[0].ID)).json();const c=(m.Text||m.HTML).match(/\b(\d{6})\b/);if(c)return c[1]}await new Promise(r=>setTimeout(r,500))}throw new Error('no mail for '+email)}
async function user(b,email,name,mobile){const c=await b.newContext(mobile?{...devices['iPhone 13']}:{viewport:{width:1200,height:900}});const p=await c.newPage();
  p.__who=email; // its page errors and console errors are reported by watch() under this name
  await p.goto(B+'/login');await p.fill('input[type=email]',email);await p.click('button:has-text("Send code")');
  await p.waitForSelector('input[autocomplete=one-time-code]');await p.fill('input[autocomplete=one-time-code]',await code(email));await p.waitForURL(/account/);
  if(name){sql(`update profiles set full_name='${name}' where id=(select id from auth.users where email='${email}')`);await p.reload()}return p}
// every page this test opens (also pages opened for one quick look) reports its page errors and console errors
function watch(p){p.on('pageerror',e=>errs.push((p.__who||'page')+' '+p.url()+' '+e.message.slice(0,160)+' [after: '+lastStep+']'));
  p.on('console',m=>{if(m.type()!=='error')return;const u=(m.location()||{}).url||'';
   // map tiles cannot load without internet in the test box: only their failed loads are let through (by the address that failed,
   // so a broken photo or font address on the same page is still an error)
   if(/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED/.test(m.text())&&/^https:\/\/tile\.openstreetmap\.org\//.test(u))return;
   if(p.__offline&&/ERR_INTERNET_DISCONNECTED/.test(m.text()))return; // the test itself took the connection away
   errs.push((p.__who||'page')+' '+p.url()+' console '+m.text().slice(0,200)+(u?' ('+u.slice(0,120)+')':'')+' [after: '+lastStep+']')});}
let lastStep='start';const step=s=>{lastStep=s.slice(0,60);console.log('✓',s)};
// Waits until a condition is true: for a part of the page that comes after it (the search engine, an answer of the server)
const until=async(f,words,ms=15000)=>{const t0=Date.now();for(;;){if(await f())return;if(Date.now()-t0>ms)throw new Error(words);await new Promise((r)=>setTimeout(r,150));}};
// A form folded into its button is open by itself while the list under it is empty: the button is pressed only when it is closed
const unfold=async(p,sel)=>{const d=p.locator(sel);await d.waitFor();if(!(await d.evaluate((e)=>e.open)))await d.locator('summary').first().click();};
const IMG=n=>(process.env.IMG_DIR||__dirname)+'/'+n+'.jpg';
// The owner's rule for prices: a number beside a pro or a company is the one they set themselves. The usual price of a job in
// the area stands only on the pages about services; anywhere else a client would read it as this pro's offer. The words of a
// price are looked for ("typical response" on a pro's page is how fast they answer, "usually costs" is the link to /services).
const USUAL=/\u2248\s*\$|typical (?:price|total)|usual price|average price|\bavg\b/i;
async function noUsual(p,where){const t=(await p.textContent('main')).replace(/\s+/g,' ');const m=t.match(USUAL);if(m)throw new Error(where+' shows the usual price of the area as somebody\u2019s price: "'+t.slice(Math.max(0,m.index-60),m.index+60)+'"');return t;}
// A request without the pro's own price still keeps a number in the database (the license rule needs one), marked as nobody's
// price: the page must not show that number, and says where the price comes from instead
async function noNumber(p,id,words,where){const [n,usual]=sql(`select coalesce(price_estimate::int::text,'none')||'|'||price_usual from bookings where id='${id}'`).split('|');const t=await noUsual(p,where);
  if(usual!=='true'||n==='none')throw new Error(where+': the kept number is not marked as the usual price: '+n+' '+usual);
  if(!t.includes(words))throw new Error(where+' does not say "'+words+'"');if(t.includes('$'+Number(n).toLocaleString('en-US')))throw new Error(where+' shows $'+n+', a price nobody named');}
// The home page names nobody and sells nothing (the owner's rules): no pro or company, no face, no photo of their work, no
// price and no word about licenses. Only a signed-in client's own past pros stand on it, as words in the line "Book again"
async function cleanHome(p,where){const h=await p.evaluate(()=>{const m=document.querySelector('main').cloneNode(true);m.querySelectorAll('p.hmine,script,style').forEach((e)=>e.remove());
   return {text:m.textContent.replace(/\u00AD/g,'').replace(/\s+/g,' '),pics:[...m.querySelectorAll('img')].map((i)=>i.getAttribute('src')||'').filter((x)=>/storage|\/photos\/|avatar|figure|supabase|_next\/image/.test(x)),links:[...m.querySelectorAll('a[href]')].map((a)=>a.getAttribute('href')).filter((x)=>/^\/(pro|company|services)(\/|$)/.test(x)),cards:m.querySelectorAll('.pc,.fig,.works').length};});
  const names=sql("select string_agg(n,'|') from (select display_name n from pros union select business_name from pros where business_name is not null union select name from companies) x").split('|').filter((x)=>x&&h.text.includes(x));
  const bad=[names.length&&'names '+names.join(', '),h.text.includes('$')&&'a price',/licen[cs]|cslb|bonded|insured/i.test(h.text)&&'a word about licenses: '+(h.text.match(/.{0,40}(?:licen[cs]|cslb|bonded|insured).{0,20}/i)||[''])[0],/popular now|no pros yet/i.test(h.text)&&'an old section',h.pics.length&&'pictures '+h.pics.join(' '),h.links.length&&'links '+h.links.join(' '),h.cards&&h.cards+' cards of pros'].filter(Boolean);
  if(bad.length)throw new Error(where+' has '+bad.join('; '));}
// A job step from its big button: "On my way" asks the minutes first (30 is picked), then each step waits about six
// seconds for Undo before it is sent and the page moves to the next one.
// "On my way" opens on the visit's own day or within 3 hours before it (0088): a run late in the evening books the first
// free time tomorrow, so such a visit is moved to two hours from now before its technician starts it (a request can be
// confirmed until an hour before its time)
const soonVisit=(id)=>sql(`update bookings set starts_at=now()+interval '2 hours' where id='${id}' and starts_at>now()+interval '3 hours' and (starts_at at time zone 'America/Los_Angeles')::date>(now() at time zone 'America/Los_Angeles')::date`);
// "Start work" without an agreed price asks once; `price` is the answer: 'none' starts without one (nothing is asked when a
// quote was accepted)
async function jobStep(p,label,next,price='none'){await p.click(`button.big-step:has-text("${label}")`);if(label==='On my way')await p.click('button:has-text("Send: on my way")');
  if(label==='Start work'&&price==='none'){const live=p.locator('.step-live button:has-text("Undo")'),ask=p.locator('button:has-text("Start without a price")');await live.or(ask).first().waitFor();if(await ask.count())await ask.click();}
  await p.waitForSelector('.step-live button:has-text("Undo")');await p.waitForSelector('.step-live button:has-text("Undo")',{state:'detached',timeout:20000});await p.waitForSelector(next,{timeout:30000})}
async function avatar(p){await p.setInputFiles('.figfield input[type=file]',IMG('face'));await p.waitForFunction(()=>(document.querySelector('input[name=photo_override]')?.value||'').length>5,null,{timeout:90000})}
// Joining starts without a trade: the license field and the list of jobs come after it
const pickTrade=(p,t='plumbing')=>p.click('.trade-pick label:has(input[value='+t+'])');
(async()=>{sql('truncate auth.users, public.companies, public.notifications, public.photo_search_log cascade');sql("insert into storage.buckets (id, name, public) values ('photos','photos',true) on conflict do nothing");await fetch(MAIL+'/api/v1/messages',{method:'DELETE'});const b=await chromium.launch();
 // b.newPage() makes its page through b.newContext() too, so this covers every page
 {const nc=b.newContext.bind(b);b.newContext=async(o)=>{const c=await nc(o);c.on('page',watch);return c;};}try{
 // company owner
 const o=await user(b,'owner@test.local','Dana Owner');step('owner signed in by email code');
 await o.goto(B+'/join/company');await o.waitForSelector('.note a[href="/join/pro?biz=1"]:has-text("Join as a one-person business")');await o.fill('input[name=name]','Peninsula Pipe Co');await o.selectOption('select[name=trade]','plumbing');await o.fill('input[name=license]','123456789');await o.fill('input[name=city]','Redwood City');await o.fill('textarea[name=about]','Plumbing company for test.');
 await o.check('input[name=agree]');await o.click('button:has-text("Register company")');await o.waitForSelector('text=A CSLB license number has 5 to 8 digits.');
 await o.evaluate(()=>document.querySelector('input[name=license]').removeAttribute('required'));await o.fill('input[name=license]','');await o.selectOption('select[name=trade]','handyman');await o.check('input[name=agree]');await o.click('button:has-text("Register company")');await o.waitForSelector('text=A CSLB license number is required.');await o.selectOption('select[name=trade]','plumbing');
 if(sql("select count(*) from companies")!=='0')throw new Error('a company without a license was saved');step('a handyman company without a license is refused too (a team needs a license); the page offers the one-person business');
 await o.fill('input[name=license]','1045001');await o.check('input[name=agree]');await o.click('button:has-text("Register company")');await o.waitForURL(/business/);step('a 9-digit license number is refused (a CSLB license has 5 to 8 digits); company registered → business page');
 const a=await user(b,'admin@test.local','Ada Admin');sql("update profiles set role='admin' where id=(select id from auth.users where email='admin@test.local')");
 await a.goto(B+'/admin');await a.click('form:has-text("Peninsula Pipe Co") button:has-text("Approve")');await a.waitForTimeout(800);
 if(sql("select status from companies")!=='verified')throw new Error('admin approve company failed');step('admin approved the company with a button');
 await o.goto(B+'/business/team');await o.click('button:has-text("New technician invite")');await o.waitForSelector('code');const inv=(await o.textContent('code')).trim();step('invite link '+inv);
 // technician
 const t=await user(b,'tech@test.local','Tom Tech',true);await t.goto(inv);await t.waitForURL(/join\/pro\?invite/);
 await t.fill('input[name=name]','Tom Tech');await avatar(t);await pickTrade(t);await t.check('input[name=svc_faucet-replacement]');await t.check('input[name=agree]');await t.click('button:has-text("Create my profile")');await t.waitForURL(/account/);if(sql("select count(*) from company_invites where opened_at is not null and used_by is not null")!=='1')throw new Error('invite stage "signed in with the link" not recorded');step('technician joined through invite (the office sees: signed in with the link → joined)');
 // solo pro
 const s=await user(b,'solo@test.local','Max Solo');await s.goto(B+'/join/pro');await s.fill('input[name=name]','Max Solo');await pickTrade(s);await s.fill('input[name=license]','1121547');await avatar(s);
 await s.fill('textarea[name=experience]','Nine years as a plumber, four on my own.');await s.fill('input[name=skills]','Water heaters, Repipes, Leak detection');
 await s.setInputFiles('.drop input[multiple] >> nth=0',[IMG('w1'),IMG('w2')]);await s.waitForFunction(()=>document.querySelectorAll('input[name=work_url]').length===2);
 await s.check('input[name=svc_faucet-replacement]');await s.fill('input[name=price_faucet-replacement]','400');await s.check('input[name=day_0]',{force:true});await s.check('input[name=day_6]',{force:true});await s.fill('input[name=start_4]','13:00');
 await s.fill('input[name=ext_yelp]','https://www.yelp.com/biz/max-solo-plumbing');await s.check('input[name=agree]');await s.click('button:has-text("Create my profile")');await s.waitForURL(/account/);if(sql("select ext_links->>'yelp' from pros where display_name='Max Solo'")!=='https://www.yelp.com/biz/max-solo-plumbing')throw new Error('review link from sign-up not saved');if(sql("select to_char(start_time,'HH24:MI')||'-'||to_char(end_time,'HH24:MI') from availability_rules a join pros p on p.id=a.pro_id where p.display_name='Max Solo' and weekday=4")!=='13:00-18:00')throw new Error('Thursday afternoon hours not saved');
 if(sql("select count(*) from availability_rules a join pros p on p.id=a.pro_id where p.display_name='Max Solo'")!=='7')throw new Error('7 working days expected');step('solo pro registered (own hours per day: Thursday 13:00–18:00)');
 for(const n of ['Tom Tech','Max Solo']){await a.goto(B+'/admin');const f=a.locator(`form:has-text("${n}")`);await f.locator('input[name=id_ok]').check();if(n==='Max Solo')await f.locator('input[name=license_ok]').check();else if(await f.locator('input[name=license_ok]').count())throw new Error('a technician without a number has a license to check');await f.locator('button:has-text("Approve")').click();await a.waitForTimeout(800)}
 if(sql("select count(*) from pros where status='verified' and id_verified")!=='2')throw new Error('admin approve pros failed');step('admin approved both pros (license + ID)');
 await s.goto(B+'/account/profile');await s.fill('textarea[name=experience]','Ten years now. Tankless heaters are my favorite.');await s.click('button:has-text("Save changes")');await s.waitForSelector('.okmsg');
 if(!sql("select experience from pros where display_name='Max Solo'").startsWith('Ten years'))throw new Error('profile edit not saved');step('pro edited profile');
 if(sql("select count(*) from pro_services p join pros x on x.id=p.pro_id where x.display_name='Max Solo' and active")!=='1')throw new Error('services lost on edit');
 await s.goto(B+'/account');await s.click('button:has-text("Go online")');await s.check('input[name=go_mode] >> nth=1');await s.selectOption('.go-online select','Redwood City');await s.click('.go-online .chip:has-text("15 mi")');await s.click('.go-online button.btn:has-text("Go online")');await s.waitForSelector('text=Online in Redwood City');if(sql("select (online_lat = 37.50)::text||'|'||online_radius_mi from pros where display_name='Max Solo'")!=='true|15')throw new Error('online place not saved rounded to the 3 km grid (0081)');
 const v=await b.newPage();await v.goto(B+'/online?city=Redwood%20City');await v.waitForSelector('text=Max Solo');if(!(await v.textContent('main')).includes('now in Redwood City'))throw new Error('map city missing');await v.screenshot({path:D+'e_online.png',fullPage:true});await v.close();step('pro went online in Redwood City → shown on the map');
 // calendar: import busy time (tomorrow 8-12) hides slots; feed link exports jobs
 await s.goto(B+'/account/calendar');await s.fill('input[name=url]','http://127.0.0.1:54398/basic.ics');await s.click('button:has-text("Save and sync")');await s.waitForSelector('text=1 busy block ahead');
 const v2=await b.newPage();await v2.goto(B+'/pro/max-solo');const slotsTxt=await v2.textContent('.slots');await v2.close();
 if(/Tomorrow8:00 AM|8:00 AMTomorrow|10:00 AMTomorrow/.test(slotsTxt.replace(/\s+/g,'')))throw new Error('busy slot still offered: '+slotsTxt);
 step('imported busy time hides tomorrow morning slots');
 await s.click('button:has-text("Create my calendar link")');await s.waitForSelector('code');const feedUrl=(await s.textContent('code')).trim();
 console.log('  techs in company:',sql("select count(*) from pros where company_id is not null"));
 // client: request a visit
 const c=await user(b,'client@test.local','Anna Client',true);step('client signed in');
 await c.goto(B+'/companies');await c.click('a.trade:has-text("Peninsula Pipe Co")');await c.waitForURL(/\/company\/peninsula-pipe-co/);
 // one technician: the page says who comes instead of offering a choice of one; nobody there set a price, so no number stands on it
 {const cp=await noUsual(c,'the company page');if(!/Who comes: Tom Tech/.test(await c.textContent('.co-solo'))||await c.locator('.choose2').count())throw new Error('a company of one technician does not say who comes');
  if(/\$\s?\d/.test(cp)||!/Price on request:.*Faucet replacement/.test(await c.textContent('#prices .co-ask')))throw new Error('a company where nobody set a price does not say "Price on request": '+(cp.match(/.{0,40}\$\s?\d.{0,20}/)||[''])[0]);}
 await c.click('.co-solo a.btn:has-text("Request a visit")');await c.waitForURL(/\/book\?company=peninsula-pipe-co/);await c.selectOption('select[name=svc]','faucet-replacement');
 {const sm=await c.textContent('.summary');if(!sm.includes('Faucet replacement')||!sm.includes('Agreed in a quote before work starts')||/\$\s?\d/.test(sm))throw new Error('the request to a company does not say that the price comes in a quote: '+sm);
  await noUsual(c,'the request to a company');if(/\$/.test(await c.textContent('select[name=svc]')))throw new Error('the list of jobs of a company shows prices nobody there set');}
 await c.click('button:has-text("Request a visit")');await c.waitForSelector('[role=alert]:has-text("Choose a day.")');await c.check('input[name=day][value=week]',{force:true});await c.fill('input[name=address]','100 Main St, Redwood City');await c.click('button:has-text("Request a visit")');await c.waitForURL(/orders\/[0-9a-f-]{36}/);
 // the order itself, opened again later (not only right after sending), says the office picks the technician
 await c.goto(c.url().split('?')[0]);if(!(await c.content()).includes('The office will assign a technician'))throw new Error('no pending assignment shown');
 await noNumber(c,c.url().match(/orders\/([0-9a-f-]{36})/)[1],'No price agreed yet. Agree on it in a quote before work starts.','the client\u2019s order');step('client requested a visit from a company page that says who comes (no price: nobody there set one), waits for assignment; the order says the price comes in the quote and shows no number');
 // office assigns
 const tomId=sql("select id from pros where display_name='Tom Tech'");
 {await o.goto(B+'/business');const af=o.locator('details.bd-change').first();await af.locator('summary').click();await af.locator('select[name=pro]').selectOption(tomId);await af.locator('input[name=time]').fill('2030-03-04T10:00');await af.locator('button:has-text("Save")').click();await o.waitForTimeout(800);}
 await c.reload();const ct=await c.content();if(!ct.includes('Tom Tech')||!ct.includes('assigned by the office'))throw new Error('assigned tech not visible to client');step('office assigned Tom → client sees him + notification');
 await c.screenshot({path:D+'e_client.png',fullPage:true});
 // day board: second visit request assigned for today, then moved through statuses from the board
 await c.goto(B+'/company/peninsula-pipe-co');await c.click('.co-solo a.btn:has-text("Request a visit")');await c.waitForURL(/\/book\?company=/);await c.selectOption('select[name=svc]','faucet-replacement');await c.check('input[name=day][value=week]',{force:true});await c.fill('input[name=address]','200 Elm St, San Carlos');
 // (the first request for the same job still waits: the form asks once, sends nothing, and the next press is one more visit)
 {const n=()=>sql("select count(*) from bookings where client_id=(select id from auth.users where email='client@test.local')"),was=n();await c.click('button:has-text("Request a visit")');
  await c.waitForSelector('.note[role=alert]:has-text("you already have an open request to Peninsula Pipe Co for this job")');if(n()!==was)throw new Error('a second request for the same job went out without a question');await c.click('button:has-text("Request a visit")');}
 await c.waitForURL(/orders\/[0-9a-f-]{36}/);await c.goto(B+'/account');
 // 23:00 today, or 00:30 tomorrow when the run starts late in the evening (the office can only pick a time in the future,
 // and "On the way" opens on the visit's day or within 3 hours before it)
 const pd=(ms)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date(ms));
 const late=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'2-digit',hourCycle:'h23'}).format(new Date()))>=22;
 const today=pd(Date.now()),day=late?pd(Date.now()+864e5):today;
 await o.goto(B+'/business/board');await o.waitForSelector('h2:has-text("Waiting for a technician")');
 // (found by its id: until a technician confirms, the office sees only the area, not the street)
 const eb=sql("select b.id from bookings b join booking_address a on a.booking_id=b.id where a.address like '200 Elm St%' order by b.created_at desc limit 1");
 {const qr=o.locator('.formcard .list:has(a[href="/orders/'+eb+'"])');if((await qr.count())!==1)throw new Error('the waiting visit is not on the board');
  await qr.locator('details.bd-change > summary').click();await qr.locator('select[name=pro]').selectOption(tomId);await qr.locator('input[name=time]').fill(day+(late?'T00:30':'T23:00'));await qr.locator('button:has-text("Save")').click();await o.waitForTimeout(900);}
 if(late)await o.goto(B+'/business/board?day='+day);else await o.reload();const col=o.locator('.bcol:has-text("Tom Tech")');if(!(await col.textContent()).includes('200 Elm St'))throw new Error('job not in Tom column');
 await col.locator('a[href="/orders/'+eb+'#step"]').click();await o.waitForFunction(()=>document.querySelector('details#step')?.open,null,{timeout:20000});
 await o.click('details#step button:has-text("Tom Tech: on the way")');await o.click('details#step button:has-text("Send the note")');
 await o.waitForFunction(()=>{const s=document.querySelector('details#step .step-live');return !s||/^✓/.test(s.innerText.trim())},null,{timeout:20000});await o.waitForTimeout(800);await o.goto(B+'/business/board'+(late?'?day='+day:''));
 if(!(await o.locator('.bcol:has-text("Tom Tech")').textContent()).includes('On the way since'))throw new Error('status not updated on board');
 await o.screenshot({path:D+'e_board.png',fullPage:true});step('day board: office assigned today job to Tom, marked him on the way (on the visit page, opened from the board)');
 // a job from an accepted quote whose technician left before the client picked the time: the board asks the office no time,
 // and after the office gives it to Tom it stays on the board, waiting for the client
 {const co=sql("select id from companies where slug='peninsula-pipe-co'"),cl=sql("select id from auth.users where email='client@test.local'"),tom=sql("select id from pros where display_name='Tom Tech'");
  const cv=sql(`select id from conversations where client_id='${cl}' limit 1`)||sql(`with x as (insert into conversations (client_id, pro_id) values ('${cl}','${tom}') returning id) select id from x`);
  const q=sql(`with x as (insert into quotes (conversation_id, pro_id, client_id, service_id, title, total, status) values ('${cv}','${tom}','${cl}','faucet-replacement','Faucet swap',350,'accepted') returning id) select id from x`);
  sql(`select set_config('nf.accepting_quote','${q}',false); insert into bookings (client_id, company_id, service_id, status, chosen_by, price_estimate, quote_id) values ('${cl}','${co}','faucet-replacement','assigning','office',350,'${q}')`);
  const qb=sql(`select id from bookings where quote_id='${q}'`);
  await o.goto(B+'/business/board');const qf=o.locator('.formcard .list:has(a[href="/orders/'+qb+'"])');await qf.waitFor();
  if(!(await qf.textContent()).includes('The client picks the time and address'))throw new Error('the board does not say the client picks the time');
  if(await qf.locator('input[name=time]').count())throw new Error('board asks for a time the client picks');
  await qf.locator('details.bd-change > summary').click();await qf.locator('select[name=pro]').selectOption(tomId);await qf.locator('button:has-text("Save")').click();await o.waitForTimeout(900);await o.reload();
  await o.waitForSelector('text=Waiting for the client to pick a time (1)');if(!(await o.locator('.formcard:has-text("Waiting for the client to pick a time")').textContent()).includes('Tom Tech'))throw new Error('waiting job shows no technician');
  if(sql(`select status||'/'||coalesce(starts_at::text,'none') from bookings where quote_id='${q}'`)!=='needs_time/none')throw new Error('quoted job is not waiting for the client');
  sql(`update bookings set status='cancelled' where quote_id='${q}'`);
  step('a quoted job whose tech left: the board asks no time, the office gives it to Tom, it waits for the client to pick a time and stays on the board');}
 // the pro adds job details under a work photo: what was done, the price, where, when
 await s.goto(B+'/account');await s.locator('details.desk-photos > summary').click();await s.locator('.pd-edit > summary').first().click();const pf=s.locator('.pd-form').first();
 await pf.locator('input[name=title]').fill('50-gallon water heater replacement');await until(async()=>(await pf.locator('select[name=service]').inputValue())==='tank-water-heater-replacement','job type not picked from the title');await pf.locator('input[name=price]').fill('2,400');await pf.locator('input[name=city]').fill('San Jose');
 await pf.locator('input[name=done_month]').fill('2026-03');await pf.locator('select[name=duration]').selectOption('day');await pf.locator('select[name=warranty]').selectOption('1y');await pf.locator('input[name=permit]').check();
 await pf.locator('textarea[name=caption]').fill('Old tank leaked from the bottom. Replaced it, added an expansion tank and a new gas flex line.');await pf.locator('button:has-text("Save details")').click();await pf.locator('text=Clients see this under the photo').waitFor();
 if(sql("select count(*) from pro_photos w join pros p on p.id=w.pro_id where p.display_name='Max Solo' and w.title='50-gallon water heater replacement' and w.price=2400 and w.done_month='2026-03' and w.permit and w.service_id='tank-water-heater-replacement'")!=='1')throw new Error('photo details not saved');
 await pf.locator('input[name=title]').fill('Заменил бойлер');await pf.locator('button:has-text("Save details")').click();await pf.locator('[role=alert]:has-text("Write in English")').waitFor();
 step('pro adds what was done, the price, city, month, warranty and a permit under a work photo; non-English text is refused');
 // client books solo pro by slot
 await c.goto(B+'/search?svc=faucet-replacement');await c.waitForSelector('.pc-wrap[data-kind=pro]');
 // the company is one line for its whole team (its technician is not named in the list), the pro is a line of his own; the only
 // number there is the one he set
 {const all=await noUsual(c,'the list of a job'),co=await c.textContent('.pc-wrap[data-kind=co]:has-text("Peninsula Pipe Co")'),mx=await c.textContent('.pc-wrap[data-kind=pro]:has-text("Max Solo")');
  if(all.includes('Tom Tech'))throw new Error('a technician of a company stands in the list by name');
  if(!/Price on request/.test(co)||/\$\s?\d/.test(co)||!/1 technician/.test(co))throw new Error('the company\u2019s line is wrong: '+co);
  if(!/\$400/.test(mx)||!/pro\u2019s own price/.test(mx))throw new Error('the pro\u2019s own price is not on his line: '+mx);}
 await c.click('.pc a.pc-link:has-text("Max Solo")');await c.waitForURL(/\/pro\/max-solo\?svc=faucet-replacement/);if((await c.locator('.works img').count())!==2)throw new Error('work photos not on public page');
 if(!/Faucet replacement/.test(await c.textContent('.yourtask'))||!/\$400/.test(await c.textContent('.yourtask')))throw new Error('the pro page does not keep the job from the list with his price: '+await c.textContent('.yourtask'));await noUsual(c,'the pro page');
 step('list of a job: the company is one line with "Price on request", Max stands with his own $400; his page keeps the job and shows real photo + 2 work photos');await c.screenshot({path:D+'e_pro.png',fullPage:true});
 await c.locator('.works .work').first().click();await c.waitForSelector('.phv');if((await c.locator('.phv-title').textContent())!=='50-gallon water heater replacement'||(await c.locator('.phv-price b').textContent())!=='$2,400')throw new Error('viewer does not show the job details');
 // one tap: details and thumbnails hide, the photo gets the screen; the price and the ask button stay; another tap brings the details back
 {const h0=(await c.locator('.phv-stage').boundingBox()).height;await c.locator('.phv-stage').tap();await c.waitForSelector('.phv-mini');
  if(await c.locator('.phv-info').count()||await c.locator('.phv-strip').count())throw new Error('one tap did not hide the details');
  if(!(await c.locator('.phv-mini').textContent()).includes('$2,400')||await c.locator('.phv-mini .phv-ask').count()!==1)throw new Error('big photo lost the price or the ask button');
  if((await c.locator('.phv-stage').boundingBox()).height<h0+80)throw new Error('photo did not get bigger');
  await c.locator('.phv-stage').tap();await c.waitForSelector('.phv-info');if(await c.locator('.phv-mini').count())throw new Error('second tap did not bring the details back')}
 await c.keyboard.press('ArrowRight');if(!/2/.test(await c.locator('.phv-count').textContent()))throw new Error('arrow does not change photo');await c.keyboard.press('Escape');await c.waitForSelector('.phv',{state:'detached'});
 // "Ask for a job like this": the request starts with the job type of the photo, even one missing from the pro's price list
 const proUrl=c.url();await c.locator('.works .work').first().click();await c.waitForSelector('.phv');
 // on a phone the title, the price and the ask button are all on screen together, without scrolling the details
 {const vh=c.viewportSize().height;for(const sel of ['.phv-title','.phv-price b','.phv-ask']){const bb=await c.locator(sel).boundingBox();if(!bb||bb.y<0||bb.y+bb.height>vh)throw new Error(sel+' is not on screen in the viewer')}}
 await c.locator('.phv-ask').click();await c.waitForURL(/\/book\?/);
 {const opt=await c.locator('select[name=svc] option:checked').textContent();if(!opt.includes('📷 50-gallon water heater replacement')||!opt.includes('$2,400'))throw new Error('chosen job is not the photo job: '+opt);if(!(await c.locator('.refwork').textContent()).includes('$2,400'))throw new Error('photo price missing on the request')}
 if(await c.locator('select[name=svc]').inputValue()!=='tank-water-heater-replacement')throw new Error('request does not start with the job of the photo');
 if(!(await c.locator('.refwork').textContent()).includes('50-gallon water heater replacement'))throw new Error('request does not show the photo title');
 step('client opens a work photo full screen: job details and price under it, arrows flip, Esc closes; "Ask for a job like this" opens a request with that job already chosen');await c.goto(proUrl);
 await c.locator('button:has-text("Message Max")').first().evaluate(e=>e.click());await c.waitForURL(/messages\//);await c.fill('textarea[name=body]','Hi Max, can you replace a kitchen faucet this week?');await c.click('button:has-text("Send")');await c.waitForTimeout(800);
 await s.goto(B+'/messages');await s.click('text=Anna C.');await s.waitForSelector('text=kitchen faucet');await s.fill('textarea[name=body]','Yes, pick any open time on my page.');await s.click('button:text-is("Send")');await s.waitForTimeout(800);
 await c.reload();await c.waitForSelector('text=pick any open time');
 await c.setInputFiles('.composer input[type=file]',IMG('w1'));await c.waitForSelector('input[name=photo_url]',{state:'attached'});await c.fill('textarea[name=body]','This is the faucet.');await c.click('button:has-text("Send")');await c.waitForTimeout(1000);
 await s.reload();await s.waitForSelector('img[alt=Photo]');step('client and pro chatted, photo sent in chat');await c.screenshot({path:D+'e_chat.png',fullPage:true});
 await c.goto(B+'/pro/max-solo?svc=faucet-replacement');await c.click('.slots a >> nth=0');await c.fill('input[name=address]','100 Main St, Redwood City');await c.click('button:has-text("Send booking request")');await c.waitForURL(/orders\/[0-9a-f-]{36}/);soonVisit(c.url().match(/orders\/([0-9a-f-]{36})/)[1]);
 if(!/Pro\u2019s price: \$400\D/.test(await noUsual(c,'the order')))throw new Error('the order does not show the pro\u2019s own price');await c.goto(B+'/account');step('client booked solo pro for a slot; the order shows the price he set, $400');
 // pro flows job to done
 await s.goto(B+'/account');await s.click('.do-list a:has-text("Visit request")');await s.waitForURL(/orders\/[0-9a-f-]{36}/);const jobUrl=s.url();
 await s.click('button:has-text("Confirm visit")');await s.waitForSelector('button:has-text("On my way")');
 await s.setInputFiles('text=Add BEFORE photos >> xpath=ancestor::label//input',IMG('w1'));await s.waitForSelector('form:has(input[name=kind][value=before]) input[name=work_url]',{state:'attached'});await s.click('button:has-text("Save job photos")');await s.waitForTimeout(700);
 for(const [l,n] of [['On my way','button.big-step:has-text("Start work")'],['Start work','button.big-step:has-text("Job done")'],['Job done','text=Waiting for the client to confirm']]){await jobStep(s,l,n)}
 await s.setInputFiles('text=Add AFTER photos >> xpath=ancestor::label//input',IMG('w2'));await s.waitForSelector('form:has(input[name=kind][value=after]) input[name=work_url]',{state:'attached'});await s.click('button:has-text("Save job photos")');await s.waitForTimeout(700);
 console.log('  photos:',sql("select string_agg(kind||'='||n, ', ') from (select kind, count(*) n from pro_photos group by kind) x"));
 console.log('  status:',sql("select status from bookings where pro_id=(select id from pros where display_name='Max Solo')"),' jobs counter:',sql("select jobs_count from pro_services ps join pros p on p.id=ps.pro_id where p.display_name='Max Solo' and service_id='faucet-replacement'"));step('pro confirmed → started → done');
 const feed=await (await fetch(feedUrl)).text();if(!feed.includes('BEGIN:VEVENT')||!feed.includes('Faucet replacement'))throw new Error('feed missing job: '+feed.slice(0,300));step('calendar feed exports the job for Google/Apple');
 // client reviews
 await c.goto(jobUrl);const shot=(w)=>c.locator('.jobstrip a',{has:c.locator('small',{hasText:w})}).locator('img').count();if((await shot('Before'))!==1||(await shot('After'))!==1)throw new Error('client does not see before/after');step('client sees before/after photos of the job (on the order)');
 await c.screenshot({path:D+'e_client2.png',fullPage:true});
 // Part 6: the review is written on the order page after the client confirms the job (the Orders list leads there); one
 // choice is needed (the overall stars, none chosen at the start), the skills are optional ("Not rated" stays empty)
 const doneB=sql("select id from bookings where pro_id=(select id from pros where display_name='Max Solo') and status='done' limit 1");
 await c.goto(B+'/orders');if((await c.locator(`a[href="/orders/${doneB}#rate"]`).count())!==1||(await c.locator('form:has(select[name=punctuality])').count()))throw new Error('orders page: no link to confirm and rate the job, or a second review form');
 await c.goto(B+'/orders/'+doneB);if(await c.locator('form.quick-review').count())throw new Error('review form before the client confirmed the job');
 await c.click('button:has-text("Confirm the job is complete")');await c.waitForSelector('form.quick-review');
 if(await c.locator('form.quick-review input[name=overall]:checked').count())throw new Error('a star is chosen before the client picks one');
 await c.click('form.quick-review button:has-text("Post review")');await c.waitForSelector('form.quick-review [role=alert]:has-text("Choose a star rating")');
 await c.click('form.quick-review .star-pick label >> nth=4');await c.click('form.quick-review summary:has-text("Rate each skill")');await c.selectOption('form.quick-review select[name=cleanliness]','4');
 await c.fill('form.quick-review textarea[name=body]','On time, clean, fair price.');await c.click('form.quick-review button:has-text("Post review")');await c.waitForSelector('text=your review is saved');
 if(sql("select overall||'-'||cleanliness||'-'||coalesce(punctuality::text,'none')||'-'||author_name from reviews where booking_id='"+doneB+"'")!=='5-4-none-Anna C.')throw new Error('review not saved as chosen: '+sql("select overall||'-'||cleanliness||'-'||coalesce(punctuality::text,'none')||'-'||author_name from reviews where booking_id='"+doneB+"'"));
 console.log('  review:',sql("select author_name||' '||overall||' '||cleanliness||' '||service_id from reviews"));step('client confirmed the job, then posted a review (no star chosen at the start, a post without one is stopped with a message, skills optional)');
 await s.goto(B+'/orders/'+doneB);for(const k of ['agreements','access','payment'])await s.selectOption(`#rate-client select[name=${k}]`,'5');await s.click('button:has-text("Save rating")');await s.waitForTimeout(800);
 if(sql("select publish_at<=now() from reviews")!=='t')throw new Error('review not published after both rated');step('pro rated client → review published');
 await s.goto(B+'/account/reviews');await s.fill('textarea[name=body]','Thank you Anna! Glad the new faucet works well.');await s.click('button:has-text("Post reply")');await s.waitForTimeout(1500);await s.screenshot({path:D+'e_reply.png',fullPage:true});await s.waitForSelector('.reply:has-text("Glad the new faucet")',{timeout:5000});
 await c.goto(B+'/pro/max-solo');await c.waitForSelector('text=Glad the new faucet');step('reply shows on the public page');
 if(sql("select count(*) from profiles where terms_version is null")!=='0')throw new Error('someone signed in without accepting the terms');
 await c.goto(B+'/terms');if(await c.locator('.legal h2').count()<15)throw new Error('terms page');await c.goto(B+'/privacy');if(await c.locator('.legal h2').count()<8)throw new Error('privacy page');
 step('every account accepted the Terms at sign-in; Terms and Privacy pages open');
 await a.goto(B+'/pro/max-solo');await a.click('button.helpful');await a.waitForTimeout(1200);
 if(sql("select helpful_count from reviews")!=='1')throw new Error('helpful vote not counted');
 await c.goto(B+'/pro/max-solo');if(await c.locator('button.helpful').count()!==0||!/1 found this helpful/.test(await c.locator('main').innerText()))throw new Error('the author reads how many found the review helpful, and has no button for the own one');
 await a.goto(B+'/admin');await a.waitForSelector('text=Suspicious review patterns');await a.goto(B+'/rules');await a.waitForSelector('text=How the rating works');
 step('a reader marks the review helpful (count 1); admin has the suspicious-pattern queue; rules explain the rating');
 // invoice: pro bills the job (labor from the booking + a material line with 9.375% tax), sends, client opens, pro marks paid
 await s.goto(B+'/account');await s.click('.do-list a:has-text("To invoice")');await s.waitForURL(/orders\/[0-9a-f-]{36}#invoice/);await s.click('main a.btn:has-text("Create invoice")');await s.waitForURL(/invoice\/new/);
 await s.click('button:has-text("+ Material")');const rows=s.locator('.invline');await rows.nth(1).locator('input').nth(0).fill('Moen faucet');await rows.nth(1).locator('input').nth(2).fill('150');
 await s.fill('input[name=tax_rate]','9.375');await s.fill('textarea[name=payment]','Zelle to Max Solo');await s.click('button:has-text("Send to client")');await s.waitForURL(/invoice\/[0-9a-f-]{36}$/);
 const total=sql("select total from invoices");if(total!==String((400+150+14.06).toFixed(2)))throw new Error('invoice total '+total);
 await c.goto(B+'/account/bills');await c.click('ul.inv-list a:has-text("NF-")');await c.waitForSelector('text=Zelle to Max Solo');await c.screenshot({path:D+'e_invoice.png',fullPage:true});
 await s.reload();await s.click('button:has-text("Mark as paid")');await s.click('button:has-text("Yes, it is paid")');await s.waitForTimeout(800);if(sql("select status from invoices")!=='paid')throw new Error('not paid');
 step('invoice: pro billed $'+total+', client opened it, pro marked it paid');
 // business card: short address, QR, vCard, print sheet
 await s.goto(B+'/account/card');await s.fill('input[name=handle]','search');await s.click('button:has-text("Save address")');await s.waitForSelector('text=reserved by the site');
 await s.fill('input[name=handle]','max');await s.click('button:has-text("Save address")');await s.waitForSelector('text=old address keeps working');
 await s.fill('input[name=phone]','(650) 555-0100');await s.click('button:has-text("Save phone")');await s.waitForTimeout(800);await s.reload();
 await s.screenshot({path:D+'e_card.png',fullPage:true});
 const v3=await b.newPage();await v3.goto(B+'/max');if(!(await v3.textContent('h1')).includes('Max Solo'))throw new Error('short address does not show the pro');
 await v3.goto(B+'/max-solo');if(!v3.url().endsWith('/max'))throw new Error('old address did not redirect: '+v3.url());
 const qr=await (await fetch(B+'/api/qr/max')).text();if(!qr.startsWith('<svg'))throw new Error('qr not svg');
 const vc=await (await fetch(B+'/api/vcard/max')).text();if(!vc.includes('FN:Max Solo')||vc.includes('555-0100'))throw new Error('vcard wrong: '+vc);
 const pp=await s.context().newPage();await pp.goto(B+'/account/card/print');if((await pp.locator('.sheet .bcard').count())!==20)throw new Error('print sheet must have 20 card sides');await pp.screenshot({path:D+'e_print.png',fullPage:true});await pp.close();await v3.close();
 step('business card: short address /max, old address redirects, QR, vCard (no private phone), print sheet of 10');await c.screenshot({path:D+'e_pro2.png',fullPage:true});
 // social: save, hide, my pros, posts, likes, recommendations, popular
 const tom=sql("select slug from pros where display_name='Tom Tech'");
 await c.goto(B+'/max');await c.click('button[aria-pressed=false]:has-text("Save")');await c.waitForSelector('button[aria-pressed=true]:has-text("Saved")');
 if(sql("select count(*) from pro_saves where status='saved'")!=='1')throw new Error('save not stored');
 // Tom set no price: his page says so in words, with no number and no usual price of the area
 await c.goto(B+'/pro/'+tom+'?svc=faucet-replacement');{await noUsual(c,'the page of a pro without prices');
  // (the arrow to the next pro says that pro's own price: it is not this one's)
  const tp=await c.$eval('.yourtask',(m)=>{const x=m.cloneNode(true);x.querySelectorAll('.yt-who').forEach((e)=>e.remove());return x.textContent.replace(/\s+/g,' ');});
  if(!/Price on request/.test(tp)||/\$\s?\d/.test(tp)||await c.locator('.prow').count())throw new Error('a pro without prices does not say "Price on request": '+tp);}
 await c.goto(B+'/search?svc=faucet-replacement');if((await c.locator('.pc-wrap[data-kind=co]:has-text("Peninsula Pipe Co")').count())!==1)throw new Error('the company is not in the list before its technician is hidden');
 await c.goto(B+'/pro/'+tom);await c.click('button:has-text("Hide")');await c.waitForSelector('text=Hidden from your search');
 // he is the company's only technician, so its line leaves the list with him
 await c.goto(B+'/search?svc=faucet-replacement');{const sr=await c.textContent('main');if(sr.includes('Tom Tech')||sr.includes('Peninsula Pipe Co')||!(await c.locator('.pc-wrap:has-text("Max Solo") .badge:has-text("My pro")').count()))throw new Error('search did not hide/flag pros');}
 step('client saved Max (♥ My pro in search) and hid Tom: the line of his company, where he is the only technician, left the list; a pro without prices says "Price on request" on his page');
 await c.goto(B+'/my-pros');const mp=await c.textContent('main');if(!mp.includes('Max Solo')||!mp.includes('Book again')||!mp.includes('Tom Tech'))throw new Error('my pros page wrong');await c.screenshot({path:D+'e_mypros.png',fullPage:true});
 step('My pros: saved Max with "Book again", Tom under Hidden');
 await s.goto(B+'/feed');await unfold(s,'#new');await s.fill('textarea[name=body]','Swapped an old faucet for a new pull-down in Redwood City.');await s.setInputFiles('.drop input >> nth=0',IMG('w1'));await s.waitForSelector('input[name=work_url]',{state:'attached'});
 await s.click('button:has-text("Post")');await s.waitForSelector('text=Posted.');if(sql("select count(*) from posts")!=='1')throw new Error('post not stored');
 step('pro posted new work with a photo');
 await c.goto(B+'/feed?tab=following');await c.waitForSelector('text=pull-down in Redwood City');await c.click('.post button[aria-label=Like]');await c.waitForSelector('.post button[aria-pressed=true]');
 if(sql("select count(*) from post_likes")!=='1')throw new Error('like not stored');if(sql("select count(*) from notifications where body like 'New post from%'")!=='1')throw new Error('saver not notified of post');
 await c.screenshot({path:D+'e_feed.png',fullPage:true});step('client saw the post in "My pros" feed, liked it, got a notification');
 await s.goto(B+'/pro/'+tom);await s.fill('input[name=note]','Great with water heaters, always on time.');await s.click('button:has-text("Recommend")');await s.waitForSelector('input[name=note]',{state:'detached'});
 await s.goto(B+'/max');await s.waitForSelector('.colls >> text=Tom Tech');if(!/(1 person|[02-9]\d* people) saved you/.test(await s.textContent('main')))throw new Error('owner save count missing');
 if(sql("select count(*) from notifications where body like '%recommends you%'")!=='1')throw new Error('colleague not notified');
 step('Max recommended Tom → shown on Max page, Tom notified');
 // community: comments, questions & answers, the pros Lounge, colleague chat
 await c.goto(B+'/feed');if(await c.locator('.cmt-form').count())throw new Error('a comment box stands in the list');await c.click('.post a[href$="#comments"]');await c.waitForURL(/feed\/[0-9a-f-]{36}/);await c.fill('.post .cmt-form input[name=body]','Nice clean job!');await c.click('.post .cmt-form button');await c.waitForSelector('.post .cmt >> text=Nice clean job!');
 if(sql("select count(*) from notifications where body like '%commented on your post.'")!=='1')throw new Error('pro not notified about comment');
 step('client commented on a post → pro notified');
 await c.goto(B+'/questions');if(!(await c.locator('.askbox').evaluate((e)=>e.open)))throw new Error('nobody has asked anything yet, and the question form is closed');await c.fill('input[name=title]','Why does my faucet drip at night?');await c.fill('textarea[name=body]','Kitchen faucet, 10 years old.');await c.selectOption('select[name=trade]','plumbing');
 await c.click('.askbox button:has-text("Post the question")');await c.waitForURL(/questions\/[0-9a-f-]{36}/);const qurl=c.url();
 await t.goto(qurl);await t.fill('textarea[name=body]','Worn cartridge most likely. A new one is $20-40; replacing it takes about an hour.');await t.click('button:has-text("Post answer")');await t.waitForSelector('.ans >> text=Worn cartridge');
 await c.goto(qurl);await c.click('.ans button:has-text("Best answer")');await c.waitForSelector('.ans.best');
 await s.goto(qurl);await s.click('.ans button:has-text("Helpful")');await s.waitForSelector('.ans button[aria-pressed=true]');
 if(sql("select count(*) from notifications where body like '%picked your answer as the best.'")!=='1'||sql("select count(*) from answer_votes")!=='1')throw new Error('best/vote not stored');
 await c.screenshot({path:D+'e_question.png',fullPage:true});
 if(!/Tom Tech[\s\S]*(CSLB #|company license|No contractor license)/.test(await c.textContent('.ans')))throw new Error('the answer card has no license line');
 await o.goto(B+'/questions?ask=1');await o.fill('input[name=title]','Faucet dripping at night');await o.waitForSelector('.similar a:has-text("Why does my faucet drip at night?")');
 step('client asked a question → Tom answered, client picked best, Max upvoted; the next person who types the same sees it with its answer');
 await s.goto(B+'/lounge');await unfold(s,'#new');await s.check('input[name=kind][value=handoff]');await s.fill('textarea[name=body]','Water heater swap in Belmont Friday, I am booked. Who can take it?');await s.click('button:has-text("Post")');await s.waitForSelector('.lpost >> text=Water heater swap');
 await t.goto(B+'/lounge');await t.click('.lpost a[href$="#replies"]');await t.waitForURL(/lounge\/[0-9a-f-]{36}/);await t.fill('.lpost .cmt-form input[name=body]','I can take it.');await t.click('.lpost .cmt-form button');await t.waitForSelector('.lreplies >> text=I can take it.');
 await c.goto(B+'/lounge');if(!(await c.textContent('main')).includes('only for verified pros')&&!(await c.textContent('main')).includes('for verified pros'))throw new Error('client saw the lounge');
 await t.goto(B+'/lounge');await t.click('.lpost button:has-text("Message")');await t.waitForURL(/messages\/[0-9a-f-]{36}/);await t.fill('textarea[name=body]','Call me 650-555-0199');await t.click('form button:has-text("Send")');await t.waitForSelector('text=Call me 650-555-0199');
 for(let i=0;i<20&&!sql("select flagged from messages where body like 'Call me%'");i++)await t.waitForTimeout(300);
 if(sql("select flagged from messages where body like 'Call me%'")!=='f')throw new Error('colleague chat should not warn about phone numbers');
 await s.goto(B+'/messages');await s.waitForSelector('text=Colleague');
 step('Lounge: Max passed a job, Tom replied and messaged him (colleague chat), client cannot see the Lounge');
 // taking jobs, schedule, colleague settings, neighbors, construction
 await s.goto(B+'/account/work');await s.click('button:has-text("Pause new jobs")');await s.waitForSelector('text=Not taking new jobs');
 await c.goto(B+'/max');await c.waitForSelector('text=is not taking new jobs right now');if(await c.locator('.pricebox2 a:has-text("Request a time")').count())throw new Error('paused pro still bookable');
 {const nc=await user(b,'newc@test.local','Nora New');let asked='';nc.on('dialog',d=>{asked=d.message();d.accept();});await nc.goto(B+'/max');await nc.click('.pricebox2 button:has-text("Message")');await nc.waitForURL(/messages\//);
  if(!/not taking new jobs/.test(asked))throw new Error('new client not warned before writing');
  const n0=sql("select count(*) from notifications n join pros p on p.id=n.user_id where p.slug='max'");
  await nc.fill('textarea[name=body]','Hello, can you come next week?');await nc.click('button:has-text("Send")');await nc.waitForSelector('text=Hello, can you come next week?');
  if(sql("select quiet::text from conversations c join pros p on p.id=c.pro_id join auth.users u on u.id=c.client_id where p.slug='max' and u.email='newc@test.local'")!=='true')throw new Error('chat from a new client is not quiet');
  if(sql("select count(*) from notifications n join pros p on p.id=n.user_id where p.slug='max'")!==n0)throw new Error('the pro was notified while paused');
  await s.goto(B+'/account');await s.waitForSelector('.desk-top.off');await s.waitForSelector('.do-list a:has-text("while paused")');}
 await s.click('.desk-top button:has-text("Take jobs")');await s.waitForSelector('.desk-top.on');
 await s.goto(B+'/account/work');await s.fill('input[name=yelp]','https://evil.example/biz/max');await s.click('form:has(input[name=yelp]) button');await s.waitForSelector('form:has(input[name=yelp]) .err');
 await s.fill('input[name=yelp]','https://www.yelp.com/biz/max-solo-plumbing-redwood-city');await s.click('form:has(input[name=yelp]) button');await s.waitForSelector('form:has(input[name=yelp]) .okmsg');
 await c.goto(B+'/max');await c.waitForSelector('.ext-box a:has-text("Yelp")');if(!/has not checked/.test(await c.textContent('.ext-box')))throw new Error('unchecked links shown as checked');
 await a.goto(B+'/admin');await a.click('.lic-q:has-text("Max Solo") button:has-text("These are theirs")');for(let i=0;i<20&&sql("select (ext_checked_at is not null)::text from pros where slug='max'")!=='true';i++)await a.waitForTimeout(300);
 await c.goto(B+'/max');if(!/NovaFides checked that these profiles/.test(await c.textContent('.ext-box')))throw new Error('links not marked checked after the admin');
 await s.goto(B+'/account/work');await s.check('input[name=day_6]',{force:true});await s.fill('input[name=start_6]','09:00');await s.fill('input[name=end_6]','13:00');await s.click('button:has-text("Save schedule")');await s.waitForSelector('text=Schedule saved.');
 if(sql("select start_time||'-'||end_time from availability_rules a join pros p on p.id=a.pro_id where p.display_name='Max Solo' and weekday=6")!=='09:00:00-13:00:00')throw new Error('schedule not saved');
 step('Max paused new jobs (no Book button for clients), resumed, set Saturday 9-13');
 await t.goto(B+'/max');await t.click('button:has-text("Add as a friend")');await t.waitForSelector('text=Request sent. You will get a notification');await t.waitForSelector('button:has-text("Take back")');
 await s.goto(B+'/friends?tab=friends');await s.waitForSelector('text=Friend requests');await s.click('.fr-row:has-text("Tom Tech") button:has-text("Accept request")');await s.waitForSelector('text=You are friends now');
 if(sql("select string_agg(split_part(p.display_name,' ',1)||'>'||split_part(q.display_name,' ',1),',' order by p.display_name) from pro_contacts c join pros p on p.id=c.pro_id join pros q on q.id=c.colleague_id where p.display_name in ('Max Solo','Tom Tech') and q.display_name in ('Max Solo','Tom Tech')")!=='Max>Tom,Tom>Max')throw new Error('not friends after accept');
 await s.goto(B+'/friends?tab=friends');await s.check('input[name=mode][value=off]');await s.click('form:has(input[name=mode]) button:has-text("Save")');await s.waitForTimeout(800);
 await t.goto(B+'/messages');await t.click('text=Max Solo');await t.waitForSelector('text=This pro does not take messages from other pros right now.');if(await t.locator('.composer textarea:visible').count())throw new Error('the chat with a pro who takes no messages from pros still has a field to write in');
 await s.goto(B+'/friends?tab=friends');await s.check('input[name=mode][value=all]');await s.click('form:has(input[name=mode]) button:has-text("Save")');await s.waitForTimeout(800);
 if(sql("select colleague_chat from pros where display_name='Max Solo'")!=='all')throw new Error('chat setting not saved');
 step('Tom asked Max to be friends, Max accepted; Max turned messages from other pros off → Tom could not write; turned back on');
 await c.goto(B+'/neighbors');await c.check('input[name=open]');await c.selectOption('select[name=city]','San Carlos');await c.check('input[name=scope][value=city]');await c.check('input[name=interest][value=electrical]');await c.click('button:has-text("Save")');await c.waitForSelector('text=Neighbors you can talk to');
 await o.goto(B+'/neighbors');await o.check('input[name=open]');await o.selectOption('select[name=city]','San Carlos');await o.check('input[name=scope][value=bayarea]');await o.click('button:has-text("Save")');await o.waitForSelector('.card.bk >> text=Anna C.');
 await o.click('.card.bk:has-text("Anna C.") button:has-text("Message")');await o.waitForURL(/messages\/[0-9a-f-]{36}/);const nurl=o.url();await o.fill('textarea[name=body]','Hi neighbor! Who did your panel?');await o.click('form button:has-text("Send")');await o.waitForSelector('text=Who did your panel?');
 await c.waitForTimeout(1000);await c.goto(B+'/messages');if(!(await c.locator('text=Neighbor').count())){await c.waitForTimeout(1500);await c.reload();}await c.waitForSelector('.badge:has-text("Neighbor")');
 await c.goto(B+'/neighbors');await c.click('.card.bk:has-text("Dana O.") button:has-text("Block")');await c.click('.confirmstep button:has-text("Yes, block")');await c.waitForSelector('text=Blocked people (1)');
 await o.goto(nurl);await o.fill('textarea[name=body]','Hello?');await o.click('form button:has-text("Send")');await o.waitForSelector('text=no longer available');
 step('neighbors: Anna (San Carlos, electrical) and Dana (whole Bay Area) found each other, chatted; Anna blocked Dana');
 // (long trade names may break in a narrow tile: the hidden hyphen is not part of the word)
 await c.goto(B+'/');{const tiles=(await c.$$eval('.tstart-row.ts-all .tstart-t',(els)=>els.map((e)=>e.textContent.replace(/\u00AD/g,'').trim()))).join('|');if(tiles!=='Plumbers|Electricians|Handymen|Construction')throw new Error('the four trades on the home page: '+tiles);}
 await c.click('.tstart-row.ts-all a.tstart-t[href="/search?trade=construction&new=1"]');await c.waitForURL(/\/search\?trade=construction/);await c.waitForSelector('h1:has-text("Construction pros")');
 step('construction is a fourth trade on the home page; its tile opens the list of that trade');
 // photo search: pro shows job photos, client searches by photo, client can hide photos of their home
 // (0103) photos of a client's home: Max asks, nothing is public before the yes; Anna answers on her order, then they stand on his page
 await s.goto(jobUrl);await s.click('button:has-text("Ask the client to show these photos on my page")');await s.waitForSelector('text=You asked the client on');
 if(sql("select count(*) from pro_photos where public")!=='0')throw new Error('photos of a client\u2019s home are public before the client said yes');
 await c.goto(jobUrl);await c.click('button:has-text("Yes, show them")');await c.waitForSelector('text=/You let Max.* show these photos on their page/');
 await s.reload();await s.waitForSelector('text=On your page: the client agreed.');
 if(sql("select count(*) from pro_photos where public and service_id='faucet-replacement'")!=='2')throw new Error('job photos not public/tagged: '+sql("select count(*) from pro_photos where public"));
 await c.goto(B+'/');await c.click('.sbox-cam');await c.waitForURL(/\/photo/);await c.setInputFiles('.photosearch input[type=file]',IMG('w2'));await c.waitForURL(/\/photo\?svc=/);
 await c.waitForSelector('text=Pros who do this');const ph=await c.textContent('main');if(!ph.includes('Max Solo')||!ph.includes('Water is leaking')||!ph.includes('Looks urgent'))throw new Error('photo search results wrong');
 if((await c.locator('.jobstrip img').count())<1)throw new Error('no job photos in photo search');await c.screenshot({path:D+'e_photo.png',fullPage:true});
 await c.goto(jobUrl);await c.click('button:has-text("Keep them private")');await c.waitForTimeout(800);
 if(sql("select count(*) from pro_photos where public")!=='0')throw new Error('client could not hide job photos');
 step('photo search: Max showed his before/after photos, client found him by a photo of the leak; client then hid the photos of their home');
 // find a part: Max records the part he installed; a client photographs the same part
 await s.goto(jobUrl);await s.fill('.partform input[name=brand]','Grohe');await s.fill('.partform input[name=part_no]','47 678 000');await s.fill('.partform input[name=name]','Pressure balance shower cartridge');
 await s.click('.partform button:has-text("Add part")');await s.waitForSelector('text=47 678 000');
 await c.goto(B+'/photo?mode=part');await c.setInputFiles('.photosearch input[type=file]',IMG('w1'));await c.waitForSelector('text=Pros who installed this part');
 const pt=await c.textContent('main');if(!pt.includes('47678000')||!pt.includes('Max Solo')||!pt.includes('Same part number'))throw new Error('part search wrong');
 const az=await c.getAttribute('a:has-text("Amazon")','href');if(!az.includes('tag=testtag-20'))throw new Error('amazon link has no partner tag: '+az);
 await c.screenshot({path:D+'e_part.png',fullPage:true});
 step('find a part: Max recorded a Grohe 47678000; client photographed a part → part number, Amazon link with partner tag, Max as installer');
 // order flow: quote in chat → accept → pick time → visit → done → client confirms → problem → admin answers
 const conv=sql("select c.id from conversations c join pros p on p.id=c.pro_id where p.display_name='Max Solo' and c.client_id=(select id from auth.users where email='client@test.local')");
 await s.goto(B+'/messages/'+conv);await s.click('button:has-text("Send a quote")');await s.fill('.quoteform input[name=title]','Replace shower cartridge');
 await s.fill('.quoteform .qline >> nth=0 >> input[name=label]','Labor');
 // a pasted sum is read whole: one with spaces around it counts in full, one with more after it is refused, not cut (Codex Part 6 review 17)
 await s.fill('.quoteform .qline >> nth=0 >> input[name=amount]',' $ 123,456.78');await s.waitForSelector('.quoteform >> text=Total: $123,456.78');
 await s.fill('.quoteform .qline >> nth=0 >> input[name=amount]','$1,250.50   $200');
 if(await s.inputValue('.quoteform .qline >> nth=0 >> input[name=amount]')!=='$1,250.50   $200'||await s.getAttribute('.quoteform .qline >> nth=0 >> input[name=amount]','aria-invalid')!=='true')throw new Error('a pasted amount with more after it was cut, not refused');
 await s.fill('.quoteform .qline >> nth=0 >> input[name=amount]','250');
 await s.fill('.quoteform .qline >> nth=1 >> input[name=label]','Grohe cartridge 47678000');await s.fill('.quoteform .qline >> nth=1 >> input[name=amount]','120');
 await s.fill('.quoteform textarea[name=includes]','Parts, cleanup, 1-year warranty on labor');await s.click('.quoteform button:has-text("Send quote")');await s.waitForSelector('text=Quote sent.');
 await c.goto(B+'/messages/'+conv);await c.waitForSelector('.quote >> text=$370.00');await c.click('.quote button:has-text("Accept quote")');await c.click('.quote button:has-text("Yes, accept")');await c.waitForURL(/\/orders\/[0-9a-f-]{36}/);const ourl=c.url();
 await c.waitForSelector('text=Price agreed: pick a time');await c.click('.day:not(:disabled) >> nth=0');await c.click('.daypick .tbtn label >> nth=0');await c.fill('input[name=address]','200 Elm St, San Carlos');await c.click('button:has-text("Send time to the pro")');await c.waitForSelector('text=Waiting for the pro to confirm the visit');soonVisit(ourl.match(/orders\/([0-9a-f-]{36})/)[1]);
 await s.goto(ourl);await s.click('button:has-text("Confirm visit")');await s.waitForSelector('button.big-step:has-text("On my way")');
 for(const [l,n] of [['On my way','button.big-step:has-text("Start work")'],['Start work','button.big-step:has-text("Job done")'],['Job done','text=Waiting for the client to confirm']]){await jobStep(s,l,n)}
 await s.waitForSelector('text=Waiting for the client to confirm');
 await c.goto(ourl);await c.click('button:has-text("Confirm the job is complete")');await c.waitForSelector('text=Job complete');
 if(sql("select price_estimate::int||' '||(client_confirmed_at is not null) from bookings where id='"+ourl.split('/').pop()+"'")!=='370 true')throw new Error('order not stored right');
 await c.click('summary:has-text("Report a problem")');await c.selectOption('select[name=kind]','quality');await c.fill('details textarea[name=body]','The shower still drips a little.');await c.click('button:has-text("Send to NovaFides")');await c.waitForSelector('text=Under review');
 await a.goto(B+'/admin');await a.fill('article:has-text("The shower still drips") textarea[name=resolution]','Max will come back on Friday to fix it at no charge.');await a.click('article:has-text("The shower still drips") button:has-text("Send the answer")');await a.waitForTimeout(800);
 await c.goto(ourl);await c.waitForSelector('text=Max will come back on Friday');await c.screenshot({path:D+'e_order.png',fullPage:true});
 step('order: Max sent a $370 quote in chat → client accepted, picked a time → visit → done → client confirmed → problem answered by admin');
 if(!(await c.locator('.bnav a[href="/orders"]').isVisible()))throw new Error('bottom nav missing on phone');
 await c.goto(B+'/max');await c.click('summary:has-text("What NovaFides checked")');await c.waitForSelector('text=is active in the official CSLB database');
 await s.goto(B+'/max');await s.click('button:has-text("Pin to my page")');await s.waitForSelector('.badge:has-text("Pinned")');
 step('phone bottom menu, "What NovaFides checked" panel, pinned post');
 // client path: search in 3 languages, estimate with photos to one pro, "I have the same", demo profile, My home, phone header
 await c.goto(B+'/search?q='+encodeURIComponent('течёт под раковиной'));await c.waitForSelector('text=What needs doing?');await c.waitForSelector('a.chip:has-text("Under-sink leak repair")');
 await c.goto(B+'/search');await c.fill('.sbox input.inp','inodoro tapado');await c.click('.sbox-go');await c.waitForURL(/svc=clogged-toilet/);
 await c.goto(B+'/');await c.fill('.sbox input.inp','leak under sink');await c.fill('.sbox-loc input','94063');if((await c.textContent('.sbox-go')).trim()!=='Find'||await c.getAttribute('.sbox input.inp','placeholder')!=='Problem, pro or company')throw new Error('the search box has other words');
 await c.click('.sbox-go');await c.waitForURL(/loc=94063/);if(!/svc=under-sink-leak-repair/.test(c.url()))throw new Error('words that name a job do not open its list: '+c.url());await c.waitForSelector('h1 .pt-where:has-text("Redwood City")');
 await c.goto(B+'/search');if((await c.inputValue('.sbox-loc input'))!=='94063')throw new Error('location not remembered');
 const tr=await c.goto(B+'/search?today=1');if(tr.status()!==200)throw new Error('today filter');
 // one quiet card leads to the questions (the answers of others are not quoted on the home page any more)
 await c.goto(B+'/');if(await c.locator('.qa2-card').count())throw new Error('old answers are still on the home page');await c.click('a.hask[href="/questions?ask=1"]:has-text("Not sure what broke?")');await c.waitForURL(/\/questions/);await c.waitForSelector('a[href^="/questions/"] .qcount, a[href^="/questions/"]');
 step('search with a ZIP: the Redwood City area shows, the place is remembered; open-hours-today filter');
 // the order + filters are remembered; saved search; client project confirmed by the pro (two pros are compared further down,
 // once there is a second independent one)
 // The client hid Tom and sees one line, where the orders are hidden (nothing to put first). The admin sees two lines: the company and Max.
 {const on=()=>a.$$eval('.sctl-sort a[aria-current="true"] > span',(els)=>els.map((e)=>e.textContent.trim()).join('|'));
  const until=(k)=>a.waitForFunction((k)=>[...document.querySelectorAll('.sctl-sort a[aria-current="true"] > span')].map((e)=>e.textContent.trim()).join('|')===k,k,{timeout:15000}).catch(async()=>{throw new Error('the order "'+k+'" is not the marked one: '+await on());});
  const memory=async()=>{const k=(await a.context().cookies()).find((x)=>x.name==='nf_sf');return decodeURIComponent(k?.value||'');};
  await a.goto(B+'/search?trade=plumbing&sf=1');if(await a.locator('.sctl-sort select').count())throw new Error('the old menu of orders is still there');
  if((await a.$$eval('.sctl-sort .chip > span',(els)=>els.map((e)=>e.textContent.trim()).join('|')))!=='Best|Soonest|Lowest price|Nearest')throw new Error('the four orders are not in the list');
  if(await on()!=='Best'||!/Places in the list are never sold/.test(await a.textContent('.sctl-why')))throw new Error('the list does not open with the best first and the rule under the orders: '+await on());
  await a.click('.sctl-sort a:has-text("Soonest")');await a.waitForURL(/sort=soon/);await until('Soonest');if(!/The first free time comes first/.test(await a.textContent('.sctl-why')))throw new Error('the page does not say what this order goes by');
  await a.click('.sctl-f > summary');await a.click('.sctl-f .chip:has-text("License checked")');await a.waitForURL(/f=lic/);await a.waitForSelector('.sctl-applied .chip.is-on:has-text("License checked")');
  {const v=await memory();if(!/sort=soon/.test(v)||!/f=lic/.test(v))throw new Error('order and filter not remembered: '+v);}
  // the next visit brings both back and says so; a search started from the home page opens clean all the same
  await a.goto(B+'/search?trade=plumbing');await a.waitForSelector('.sctl-restored:has-text("Your sort and filters from last time are on.")');await until('Soonest');if(!(await a.locator('.sctl-applied .chip.is-on:has-text("License checked")').count()))throw new Error('the filter of the last visit did not come back');
  await a.goto(B+'/');await a.click('.tstart-row.ts-all a.tstart-t[href="/search?trade=plumbing&new=1"]');await a.waitForURL(/trade=plumbing&new=1/);await until('Best');if(await a.locator('.sctl-restored, .sctl-applied').count())throw new Error('a search from the home page keeps the filters of the last visit');
  await a.goto(B+'/search?trade=plumbing');await a.click('.sctl-restored button:has-text("Reset")');await until('Best');await a.waitForFunction(()=>!document.querySelector('.sctl-applied'));{const v=await memory();if(/soon|lic/.test(v))throw new Error('Reset did not clear the memory: '+v);}
  // companies and independent pros: a switch with numbers over the same list
  // (while the page answers a tap its old numbers are left off)
  await a.waitForFunction(()=>document.querySelectorAll('.sctl-kind .cnt').length===3);
  if((await a.$$eval('.sctl-kind > *',(els)=>els.map((e)=>e.textContent.trim()).join('|')))!=='All2|Companies1|Independent pros1')throw new Error('the switch over the list: '+(await a.$$eval('.sctl-kind > *',(els)=>els.map((e)=>e.textContent.trim()).join('|'))));
  await a.click('.sctl-kind a:has-text("Companies")');await a.waitForURL(/f=co/);await a.waitForFunction(()=>document.querySelectorAll('.pc-wrap').length===1&&document.querySelector('.pc-wrap').dataset.kind==='co');
  if(!/Peninsula Pipe Co/.test(await a.textContent('.pc-wrap')))throw new Error('Companies does not leave the company');
  await a.click('.sctl-kind a:has-text("Independent pros")');await a.waitForURL(/f=solo/);await a.waitForFunction(()=>document.querySelectorAll('.pc-wrap').length===1&&document.querySelector('.pc-wrap').dataset.kind==='pro');
  // a company is not compared with a person, and one pro alone has nobody to be compared with
  await a.click('.sctl-kind a:has-text("All")');await a.waitForFunction(()=>document.querySelectorAll('.pc-wrap').length===2);if(await a.locator('.cmp-t').count())throw new Error('compare boxes with one independent pro in the list');}
 await c.goto(B+'/search?trade=plumbing&sf=1');await c.click('.savesearch button');await c.waitForSelector('.savesearch:has-text("Stop alerts")');
 if(sql("select count(*) from saved_searches")!=='1')throw new Error('saved search not stored');
 step('search: four orders as links (the marked one says what it goes by), order and filter remembered for the next visit but not for a search from the home page, Reset, the switch All / Companies / Independent pros, alert about new plumbers saved');
 const maxId=sql("select id from pros where display_name='Max Solo'");
 await c.goto(B+'/projects/new?pro='+maxId);await c.setInputFiles('.drop input >> nth=0',IMG('w2'));await c.waitForSelector('input[name=photo_url]',{state:'attached'});
 await c.fill('textarea[name=body]','New faucet in our kitchen, done in an hour.');await c.click('button:has-text("Send to the pro")');await c.waitForURL(/\/client\/.*sent=1/);
 await s.goto(B+'/account/projects');await s.click('button.confirm-proj');await s.waitForTimeout(1000);
 if(sql("select status from client_projects")!=='confirmed')throw new Error('project not confirmed');
 await c.goto(B+'/feed');await c.waitForSelector('.proj:has-text("New faucet in our kitchen")');
 await c.goto(B+'/'+sql("select slug from pros where id='"+maxId+"'"));await c.waitForSelector('.proj');
 step('client shared a project with photos → Max confirmed it was his job → it shows in the feed and on his page');
 await c.goto(B+'/callback?pro=max');await c.fill('input[name=phone]','(650) 555-0177');await c.fill('textarea[name=problem]','Water heater leaks from the bottom.');await c.click('form.formcard button.btn');await c.waitForURL(/\/messages\/.*sent=callback/);
 if(!sql("select body from messages where body like '%Call-back request%'").includes('555-0177'))throw new Error('callback not in chat');
 await o.goto(B+'/business/team');await o.click('summary:has-text("Add a technician")');await o.fill('details input[name=name]','Joe Prefill');await o.selectOption('details select[name=trade]','electrical');await o.fill('details input[name=area]','San Carlos');await o.click('button:has-text("Create the invite link")');await o.waitForTimeout(1000);
 if(sql("select prefill->>'name' from company_invites where prefill->>'name' is not null")!=='Joe Prefill')throw new Error('prefilled invite missing');
 await o.waitForSelector('.card:has-text("Joe Prefill") a[href^="sms:"]');
 step('client asked Max for a call back (phone + time in the chat); the office added a technician with a prefilled profile and an SMS/email link');
 await s.goto(B+'/account/profile');await s.click('button:has-text("Add your own service")');await s.fill('input[name=custom_name]','Water softener service');await s.fill('input[name=custom_price]','450');await s.click('button:has-text("Save changes")');await s.waitForTimeout(1500);
 if(sql("select name||' '||price::int from pro_custom_services")!=='Water softener service 450')throw new Error('own service not saved');
 await s.goto(B+'/max');await s.waitForSelector('.prow:has-text("Water softener service")');
 step('pro added an own service (not in the list) with a price → it shows on his page');
 // draft: typed text survives a reload and a language switch; trash clears a field; non-English text is flagged
 await s.goto(B+'/account/profile');await s.waitForTimeout(900);await s.fill('textarea[name=bio]','Тест черновика');await s.waitForTimeout(300);await s.waitForSelector('.en-warn');
 // a field the person did not touch is not put back from the draft: it shows what is saved now (e.g. edited on another device)
 const exKeep=sql("select coalesce(experience,'') from pros where display_name='Max Solo'");sql("update pros set experience='Saved on another device: 12 years.' where display_name='Max Solo'");
 await s.reload();await s.waitForFunction(()=>document.querySelector('textarea[name=bio]').value==='Тест черновика');await s.waitForSelector('.draft-note');
 await s.waitForTimeout(300);const exNow=await s.inputValue('textarea[name=experience]');sql(`update pros set experience='${exKeep.replace(/'/g,"''")}' where display_name='Max Solo'`);
 if(exNow!=='Saved on another device: 12 years.')throw new Error('the draft put back a field the person did not touch: '+exNow);
 await s.goto(B+'/lang?to=es&back=%2Faccount%2Fprofile');await s.waitForFunction(()=>document.querySelector('textarea[name=bio]')?.value==='Тест черновика');await s.goto(B+'/lang?to=en&back=%2Faccount%2Fprofile');
 await s.hover('textarea[name=bio]');await s.click('textarea[name=bio] + .clear-btn');if((await s.inputValue('textarea[name=bio]'))!=='')throw new Error('trash did not clear');
 await s.click('.draft-note button');await s.waitForLoadState('load');await s.waitForTimeout(800);
 step('profile form keeps typed text after reload and language switch (only the fields typed in: an untouched field shows what is saved), trash button clears a field, non-English text is flagged');
 // after a save that went through, a failed save keeps the newly typed text in the draft: the draft is compared with
 // what is saved, not with the unsaved form (a Codex find: the description was lost after the reload)
 const bioKeep=sql("select coalesce(bio,'') from pros where display_name='Max Solo'");
 try{
  await s.goto(B+'/account/profile');await s.waitForTimeout(900);
  await s.fill('textarea[name=bio]','Saved first: small plumbing repairs.');await s.click('button:has-text("Save changes")');await s.waitForSelector('.okmsg');
  await s.fill('textarea[name=bio]','Typed after the save: leaks and faucets.');await s.fill('input[name=end_1]','07:00');await s.waitForSelector('.submit-wrap.blocked:has-text("the end must be after the start")',{state:'attached'});
  // the form itself stops wrong hours now; a save that fails on its way (no connection) keeps what was typed
  await s.fill('input[name=end_1]','18:00');await s.waitForFunction(()=>!document.querySelector('.submit-wrap.blocked'));
  s.__offline=true;await s.context().setOffline(true);await s.click('button:has-text("Save changes")');await s.waitForSelector('div.err[role=alert]:has-text("The site did not answer")');await s.context().setOffline(false);await s.waitForTimeout(400);
  await s.reload();await s.waitForFunction(()=>document.querySelector('textarea[name=bio]')?.value==='Typed after the save: leaks and faucets.',null,{timeout:10000}).catch(async()=>{throw new Error('the draft lost the text typed after a save: '+await s.inputValue('textarea[name=bio]'));});
  if(sql("select bio from pros where display_name='Max Solo'")!=='Saved first: small plumbing repairs.')throw new Error('the failed save changed the description');
 }finally{sql(`update pros set bio='${bioKeep.replace(/'/g,"''")}' where display_name='Max Solo'`);await s.evaluate(()=>localStorage.removeItem('nf_draft_pro-edit')).catch(()=>{});}
 // two own services: after a reload each row keeps its own price (the form-wide draft leaves these rows to their own draft)
 await s.goto(B+'/account/profile');await s.waitForTimeout(900);await s.click('button:has-text("Add your own service")');
 await s.locator('input[name=custom_name]').nth(1).fill('Faucet repair');await s.locator('input[name=custom_price]').nth(1).fill('100');
 await s.locator('input[name=custom_price]').nth(0).fill('500');await s.waitForTimeout(400);
 await s.reload();await s.waitForSelector('.draft-note');await s.waitForTimeout(600);
 const ownRows=await s.locator('input[name=custom_name]').evaluateAll((els)=>els.map((e)=>e.value));const ownPrices=await s.locator('input[name=custom_price]').evaluateAll((els)=>els.map((e)=>e.value));
 if(ownRows.join('|')!=='Water softener service|Faucet repair'||ownPrices.join(',')!=='500,100')throw new Error('own services after a reload: '+ownRows.join('|')+' '+ownPrices.join(','));
 await s.click('.draft-note button');await s.waitForLoadState('load');await s.waitForTimeout(800);
 if(sql("select string_agg(name||' '||price::int, ', ') from pro_custom_services")!=='Water softener service 450')throw new Error('own services changed without saving');
 step('after a save that went through, a failed save keeps the new description in the draft; two own services keep their own prices after a reload');
 // Codex review 16: two saves in a row, then the old text typed back: the draft compares with the second save and keeps it
 const bioKeep2=sql("select coalesce(bio,'') from pros where display_name='Max Solo'");
 try{
  await s.goto(B+'/account/profile');await s.waitForTimeout(900);
  await s.fill('textarea[name=bio]','First save: small plumbing repairs.');await s.click('button:has-text("Save changes")');await s.waitForSelector('.okmsg');
  await s.fill('textarea[name=bio]','Second save: faucets and leaks.');await s.click('button:has-text("Save changes")');
  for(let i=0;i<60&&sql("select bio from pros where display_name='Max Solo'")!=='Second save: faucets and leaks.';i++)await s.waitForTimeout(250);
  await s.waitForTimeout(800);
  await s.fill('textarea[name=bio]','First save: small plumbing repairs.');await s.waitForTimeout(400);
  await s.reload();await s.waitForFunction(()=>document.querySelector('textarea[name=bio]')?.value==='First save: small plumbing repairs.',null,{timeout:10000}).catch(async()=>{throw new Error('after two saves the draft lost the text typed back: '+await s.inputValue('textarea[name=bio]'));});
  if(sql("select bio from pros where display_name='Max Solo'")!=='Second save: faucets and leaks.')throw new Error('the typed-back text was saved without Save');
 }finally{sql(`update pros set bio='${bioKeep2.replace(/'/g,"''")}' where display_name='Max Solo'`);await s.evaluate(()=>{for(const k of ['','_custom'])localStorage.removeItem('nf_draft_pro-edit'+k);}).catch(()=>{});}
 // one own service changed, a row added, the first row removed, reload: the removed service does not come back
 await s.goto(B+'/account/profile');await s.waitForTimeout(900);
 if((await s.locator('input[name=custom_name]').count())!==1)throw new Error('expected one own service before the check');
 await s.fill('input[name=custom_name]','Water softener repair');await s.fill('input[name=custom_price]','475');
 await s.click('button:has-text("Add your own service")');await s.locator('.cs-row .cs-del').first().click();await s.waitForTimeout(400);
 await s.reload();await s.waitForSelector('.draft-note');await s.waitForTimeout(600);
 const leftRows=await s.locator('input[name=custom_name]').evaluateAll((els)=>els.map((e)=>e.value));const leftPrices=await s.locator('input[name=custom_price]').evaluateAll((els)=>els.map((e)=>e.value));
 if(leftRows.length!==1||leftRows[0]!==''||leftPrices[0]!=='')throw new Error('the removed own service came back after a reload: '+leftRows.join('|')+' '+leftPrices.join(','));
 await s.click('.draft-note button');await s.waitForLoadState('load');await s.waitForTimeout(800);
 if(sql("select string_agg(name||' '||price::int, ', ') from pro_custom_services")!=='Water softener service 450')throw new Error('own services changed without saving');
 if(await s.getAttribute('input[name=languages]','maxlength')!=='120'||await s.getAttribute('input[name=area]','maxlength')!=='60')throw new Error('languages and area fields do not stop at what the server keeps');
 step('two saves in a row, then the old text typed back: kept after a reload; a removed own service does not come back; languages and area stop at what the server keeps');
 // while a save is on its way the form is locked (nothing can be typed that this save would lose); what is typed right after its answer stays in the draft
 const bioKeep3=sql("select coalesce(bio,'') from pros where display_name='Max Solo'");
 try{
  await s.goto(B+'/account/profile');await s.waitForTimeout(900);
  await s.route('**/account/profile',async(rt)=>{if(rt.request().method()==='POST')await new Promise((r)=>setTimeout(r,2500));await rt.continue();});
  await s.fill('textarea[name=bio]','Faucet repair only.');await s.click('button:has-text("Save changes")');await s.waitForSelector('button:has-text("Saving")');
  const bioLocked=()=>s.evaluate(()=>Boolean(document.querySelector('textarea[name=bio]').closest('[inert]')));
  if(!(await bioLocked()))throw new Error('the profile form can be changed while its save is on its way');
  await s.waitForSelector('.okmsg',{timeout:15000});await s.unroute('**/account/profile');await s.waitForTimeout(500);
  if(sql("select bio from pros where display_name='Max Solo'")!=='Faucet repair only.')throw new Error('the save did not send the text from the moment Save was pressed');
  if(await bioLocked())throw new Error('the profile form stays locked after the answer');
  await s.fill('textarea[name=bio]','Faucet repair only. And leak detection.');await s.waitForTimeout(300);
  await s.reload();await s.waitForFunction(()=>document.querySelector('textarea[name=bio]')?.value==='Faucet repair only. And leak detection.',null,{timeout:10000}).catch(async()=>{throw new Error('text typed right after a save was lost: '+await s.inputValue('textarea[name=bio]'));});
  await s.waitForSelector('.draft-note');
 }finally{await s.unroute('**/account/profile').catch(()=>{});sql(`update pros set bio='${bioKeep3.replace(/'/g,"''")}' where display_name='Max Solo'`);await s.evaluate(()=>{for(const k of ['','_custom'])localStorage.removeItem('nf_draft_pro-edit'+k);}).catch(()=>{});}
 // an own service in another language, then removed: the warning goes away and Save works again
 await s.goto(B+'/account/profile');await s.waitForTimeout(900);
 await s.click('button:has-text("Add your own service")');await s.locator('input[name=custom_name]').last().fill('Ремонт крана');
 await s.waitForSelector('.en-warn');await s.waitForSelector('.submit-wrap.blocked');
 await s.locator('.cs-row .cs-del').last().click();
 await s.waitForFunction(()=>!document.querySelector('.en-warn')&&!document.querySelector('.submit-wrap.blocked'),null,{timeout:5000}).catch(async()=>{throw new Error('a removed own service still blocks Save: '+(await s.locator('.en-warn').count())+' warning(s), blocked='+(await s.locator('.submit-wrap.blocked').count()));});
 await s.evaluate(()=>{for(const k of ['','_custom'])localStorage.removeItem('nf_draft_pro-edit'+k);});
 step('the profile form is locked while a save is on its way, text typed right after it stays in the draft; a removed own service in another language no longer blocks Save');
 // Codex review 18: a save in one tab does not delete own services another tab added and did not save yet
 {const bioKeep4=sql("select coalesce(bio,'') from pros where display_name='Max Solo'");const s2=await s.context().newPage();
  try{
   await s2.goto(B+'/account/profile');await s.goto(B+'/account/profile');await s2.waitForTimeout(900);await s.waitForTimeout(300);
   await s2.click('button:has-text("Add your own service")');await s2.locator('input[name=custom_name]').last().fill('Garbage disposal swap');await s2.locator('input[name=custom_price]').last().fill('180');await s2.waitForTimeout(400);
   await s.fill('textarea[name=bio]','Faucets and leaks.');await s.click('button:has-text("Save changes")');await s.waitForSelector('.okmsg',{timeout:15000});await s.waitForTimeout(500);
   if(sql("select string_agg(name||' '||price::int, ', ') from pro_custom_services where pro_id=(select id from pros where display_name='Max Solo')")!=='Water softener service 450')throw new Error('the other tab\'s own service was saved without Save there');
   await s2.reload();await s2.waitForFunction(()=>[...document.querySelectorAll('input[name=custom_name]')].some((e)=>e.value==='Garbage disposal swap'),null,{timeout:10000}).catch(()=>{});
   const names=await s2.locator('input[name=custom_name]').evaluateAll((els)=>els.map((e)=>e.value));
   if(!names.includes('Garbage disposal swap'))throw new Error('a save in one tab deleted the own service another tab had added: '+names.join('|'));
  }finally{await s2.close().catch(()=>{});sql(`update pros set bio='${bioKeep4.replace(/'/g,"''")}' where display_name='Max Solo'`);await s.evaluate(()=>{for(const k of ['','_custom','_photo','_map','_work','_trade'])localStorage.removeItem('nf_draft_pro-edit'+k);}).catch(()=>{});}
 }
 step('a save in one tab does not delete own services another tab added and did not save yet');
 // Codex review 19: a tab left open that did not change own services does not put its older list back over one saved
 // since in another tab, also after that tab saved its own change before
 {const bioKeep5=sql("select coalesce(bio,'') from pros where display_name='Max Solo'");const s2=await s.context().newPage();
  const own=()=>sql("select string_agg(name||' '||price::int, ', ' order by id) from pro_custom_services where pro_id=(select id from pros where display_name='Max Solo')");
  const until=async(f,what)=>{for(let i=0;i<60;i++){if(f())return;await s.waitForTimeout(250);}throw new Error('timed out: '+what);};
  const bio=()=>sql("select coalesce(bio,'') from pros where display_name='Max Solo'");
  try{
   await s.goto(B+'/account/profile');await s2.goto(B+'/account/profile');
   await s2.click('button:has-text("Add your own service")');await s2.locator('input[name=custom_name]').last().fill('Garbage disposal swap');await s2.locator('input[name=custom_price]').last().fill('180');
   await s2.click('button:has-text("Save changes")');await until(()=>own()==='Water softener service 450, Garbage disposal swap 180','tab 2 saves its own service: '+own());
   await s2.waitForSelector('.okmsg',{timeout:15000});
   await s.fill('textarea[name=bio]','Faucets, leaks and disposals.');await s.click('button:has-text("Save changes")');await until(()=>bio()==='Faucets, leaks and disposals.','tab 1 saves the description');
   await s.waitForSelector('.okmsg',{timeout:15000});
   if(own()!=='Water softener service 450, Garbage disposal swap 180')throw new Error('a save in a tab left open put its older own-services list back: '+own());
   await s.reload();await s.waitForFunction(()=>[...document.querySelectorAll('input[name=custom_name]')].some((e)=>e.value==='Garbage disposal swap'),null,{timeout:10000});
   await s.click('button:has-text("Add your own service")');await s.locator('input[name=custom_name]').last().fill('Tub caulking');await s.locator('input[name=custom_price]').last().fill('120');
   await s.click('button:has-text("Save changes")');await until(()=>own()==='Water softener service 450, Garbage disposal swap 180, Tub caulking 120','tab 1 saves a new own service: '+own());
   // tab 2 still shows the message of its earlier save: wait for this save's own answer (the server writes the own
   // services after the description, so the description alone does not say the save is over)
   await s2.fill('textarea[name=bio]','Faucets and disposals.');
   const saved2=s2.waitForResponse((r)=>r.request().method()==='POST'&&Boolean(r.request().headers()['next-action']),{timeout:20000});
   await s2.click('button:has-text("Save changes")');await (await saved2).finished();
   // Codex review 21: the save itself went through (an error answer after the description was written would leave both
   // checks below true)
   {const body=await (await saved2).text();if(!/"saved":true/.test(body)||/"error":/.test(body))throw new Error('tab 2\'s save did not go through: '+body.slice(0,300));}
   await s2.waitForSelector('.okmsg',{timeout:10000});if(await s2.locator('div.err[role=alert]').count())throw new Error('tab 2 shows an error: '+await s2.textContent('div.err[role=alert]'));
   if(bio()!=='Faucets and disposals.')throw new Error('tab 2 did not save the description: '+bio());
   if(own()!=='Water softener service 450, Garbage disposal swap 180, Tub caulking 120')throw new Error('a tab that saved its own services before put its list back over a newer one: '+own());
  }finally{await s2.close().catch(()=>{});sql(`update pros set bio='${bioKeep5.replace(/'/g,"''")}' where display_name='Max Solo'`);
   sql("delete from pro_custom_services where name in ('Garbage disposal swap','Tub caulking') and pro_id=(select id from pros where display_name='Max Solo')");
   await s.evaluate(()=>{for(const k of ['','_custom','_photo','_map','_work','_trade'])localStorage.removeItem('nf_draft_pro-edit'+k);}).catch(()=>{});}
 }
 step('a tab left open with an older own-services list does not put it back over one saved in another tab (also after its own save)');
 // Codex review 20: prices are compared in cents, so a saved $200.50 changed to $201 counts as a change and is saved
 {const own1="name='Water softener service' and pro_id=(select id from pros where display_name='Max Solo')";
  sql(`update pro_custom_services set price=200.50 where ${own1}`);
  try{
   await s.goto(B+'/account/profile');
   const i=await s.locator('input[name=custom_name]').evaluateAll((els)=>els.findIndex((e)=>e.value==='Water softener service'));if(i<0)throw new Error('own service not shown');
   const pr=s.locator('input[name=custom_price]').nth(i);if(await pr.inputValue()!=='200.5')throw new Error('saved price not shown: '+await pr.inputValue());
   await pr.fill('201');
   const saved=s.waitForResponse((r)=>r.request().method()==='POST'&&Boolean(r.request().headers()['next-action']),{timeout:20000});
   await s.click('button:has-text("Save changes")');await (await saved).finished();
   {const body=await (await saved).text();if(!/"saved":true/.test(body)||/"error":/.test(body))throw new Error('the price save did not go through: '+body.slice(0,300));}
   if(sql(`select price from pro_custom_services where ${own1}`)!=='201.00')throw new Error('a price changed from $200.50 to $201 was not saved: '+sql(`select price from pro_custom_services where ${own1}`));
  }finally{sql(`update pro_custom_services set price=450 where ${own1}`);await s.evaluate(()=>{for(const k of ['','_custom','_photo','_map','_work','_trade'])localStorage.removeItem('nf_draft_pro-edit'+k);}).catch(()=>{});}
 }
 step('an own service price changed from $200.50 to $201 is saved (prices compared in cents)');
 await s.goto(B+'/account/profile');await s.waitForSelector('.sa-map.leaflet-container');await s.fill('.sa-bar input','Redwood City');await s.click('.sa-bar button:has-text("Find")');await s.waitForFunction(()=>(document.querySelector('input[name=service_polygon]')?.value||'').length>10);
 await s.click('.sa button:has-text("Bigger area")');await s.click('.sa button:has-text("Bigger area")');await s.waitForTimeout(800);await s.locator('.sa-mid').first().click({timeout:60000});await s.waitForFunction(()=>JSON.parse(document.querySelector('input[name=service_polygon]').value).length===9);
 await s.click('button:has-text("Save changes")');await s.waitForTimeout(1500);
 if(sql("select jsonb_array_length(service_polygon)||' '||(service_radius_mi>10)::text from pros where display_name='Max Solo'")!=='9 true')throw new Error('service area not saved: '+sql("select service_polygon, service_radius_mi from pros where display_name='Max Solo'"));
 await c.goto(B+'/search?sf=1&loc=94061');await c.waitForSelector('.why:has-text("Works in your area")');
 // His page says the area in words first and loads the map only on a tap (Part 8: speed); the ZIP box answers from the same area.
 await c.goto(B+'/max');await c.waitForSelector('#area .area-t');if(await c.$('.leaflet-container'))throw new Error('the map loaded before it was asked for');
 await c.fill('#zipq','94061');await c.click('.zip-row button');await c.waitForSelector('.zip-ans.yes');
 await c.click('.area-map-btn');await c.waitForSelector('.sa.ro .leaflet-container');
 step('Max drew his service area on the map (Redwood City, made bigger, added a corner point) → a client in 94061 sees “Works in your area”; his page says the area in words, answers “yes” for 94061 and shows the map on a tap');
 for(const u of ['/robots.txt','/sitemap.xml','/manifest.webmanifest','/services','/services/faucet-replacement','/near/redwood-city']){const r=await c.goto(B+u);if(r.status()!==200)throw new Error('page '+u+' '+r.status());
  // the usual prices of the area live here, on the pages about services, and nowhere else
  if(u==='/services'&&!/Typical totals for the Bay Area/.test(await c.textContent('main')))throw new Error('the page of services lost the usual prices');
  if(u==='/services/faucet-replacement'&&!/Typical total in the Bay Area\s*\$\d+\u2013\$\d+/.test((await c.textContent('.svc-price')).replace(/\s+/g,' ')))throw new Error('the page of a service lost its usual price: '+await c.textContent('.svc-price'));}
 await c.goto(B+'/max');if(!(await c.content()).includes('application/ld+json'))throw new Error('no structured data on pro page');
 step('Google: robots, sitemap, app manifest, service and city pages, structured data on the pro page');
 const nl=await user(b,'nolic@test.local','Nick Solo');await nl.goto(B+'/join/pro?biz=1');await nl.waitForSelector('.note:has-text("One-person business without a CSLB license")');await nl.fill('input[name=name]','Nick Solo');await avatar(nl);await pickTrade(nl);
 await nl.click('details.grp >> nth=0');await nl.check('input[name=svc_faucet-replacement]');await nl.click('summary:has-text("Water Heaters")');await nl.check('input[name=svc_tank-water-heater-replacement]');
 if(!(await nl.locator('.sv-row.lic').count()))throw new Error('no red rows without license');const ks=nl.locator('.sv-row:has(input[name=svc_kitchen-sink-installation])');if(await ks.evaluate(e=>e.classList.contains('lic')))throw new Error('kitchen sink $775 red without license');await nl.fill('input[name=price_kitchen-sink-installation]','1200');if(!(await ks.evaluate(e=>e.classList.contains('lic'))))throw new Error('$1200 not red');await nl.fill('input[name=price_kitchen-sink-installation]','775');if(await ks.evaluate(e=>e.classList.contains('lic')))throw new Error('$775 still red');await nl.check('input[name=agree]');if(!(await nl.locator('.submit-wrap.blocked').count()))throw new Error('create not blocked with red jobs');await nl.hover('.submit-wrap');await nl.waitForSelector('.submit-tip:visible:has-text("CSLB license")');
 await nl.uncheck('input[name=svc_tank-water-heater-replacement]');
 // the name and the business name each say what is wrong, right under the field; the button says it too
 const bizErr='label:has(input[name=business_name]) .err',nameErr='label:has(input[name=name]) .err';
 await nl.fill('input[name=name]','Nick Licensed');await nl.waitForSelector(nameErr+':has-text("Your name cannot say")');await nl.fill('input[name=name]','Nick Solo');await nl.waitForSelector(nameErr,{state:'detached'});
 await nl.fill('input[name=business_name]','Nick Licensed Plumbing');await nl.waitForSelector(bizErr+':has-text("only licensed contractors may say that")');
 if(await nl.locator(nameErr).count())throw new Error('the name field warns about the business name');
 await nl.hover('.submit-wrap');await nl.waitForSelector('.submit-tip:visible:has-text("only licensed contractors may say that")');
 // the server refuses it as well (the form is sent past the dimmed button), and nothing is saved
 await nl.evaluate(()=>document.querySelector('input[name=agree]').closest('form').requestSubmit());
 await nl.waitForSelector('div.err[role=alert]:has-text("only licensed contractors may say that")',{timeout:30000});
 const nid=sql("select id from auth.users where email='nolic@test.local'");
 if(sql(`select count(*) from pros where id='${nid}'`)!=='0')throw new Error('a business name that claims a license was saved');
 // look-alike tricks are caught too
 for(const t of ['Nick L1c 1045001','Nick L1c1045001','Nick C.S.L.B. Repairs','Nick Licen\u200Bsed Plumbing','Nick B0nded Repairs']){await nl.fill('input[name=business_name]','Nick Repairs');await nl.waitForSelector(bizErr,{state:'detached'});await nl.fill('input[name=business_name]',t);await nl.waitForSelector(bizErr+':has-text("only licensed contractors")');}
 // letters that only look Latin and a two-letter name stop the button and say why
 const tip=async(re)=>{await nl.hover('.submit-wrap');await nl.waitForFunction((r)=>new RegExp(r).test(document.querySelector('.submit-tip')?.textContent||''),re.source);};
 const off=async(why)=>{if(!(await nl.locator('button:has-text("Create my profile")').isDisabled()))throw new Error('the button is not stopped: '+why);};
 await nl.fill('input[name=business_name]','Nick \uA4E1\uA4F2\uA4DA Repairs');await tip(/Latin letters, digits and common signs/);await off('look-alike letters');
 await nl.fill('input[name=business_name]','NR');await tip(/at least 3 letters/);await off('two-letter business name');
 // the description cannot say it either: under the field, on the button and by the server
 const bioErr='label:has(textarea[name=bio]) .err';
 await nl.fill('input[name=business_name]',"Nick's Fix-It Shop");await nl.waitForSelector(bizErr,{state:'detached'});
 await nl.fill('textarea[name=bio]','\uA731ink and drain repairs');await nl.waitForSelector(bioErr+':has-text("only look Latin")');await off('look-alike letters in the description');
 await nl.fill('textarea[name=bio]','Licensed and bonded handyman, 20 years');await nl.waitForSelector(bioErr+':has-text("your description, experience, skills and area cannot claim a license")');await tip(/description, experience, skills and area cannot claim/);
 await nl.evaluate(()=>document.querySelector('input[name=agree]').closest('form').requestSubmit());
 await nl.waitForSelector('div.err[role=alert]:has-text("your description, experience, skills and area cannot claim a license")',{timeout:30000});
 if(sql(`select count(*) from pros where id='${nid}'`)!=='0')throw new Error('a description that claims a license was saved');
 // honest words pass: not licensed, worked for a licensed contractor, "contract" alone
 await nl.fill('textarea[name=bio]','Not licensed. I worked for a licensed contractor for 8 years. Small repairs, no contract needed, done by me alone.');await nl.waitForSelector(bioErr,{state:'detached'});
 await nl.click('button:has-text("Create my profile")');await nl.waitForURL(/account/);
 if(sql(`select business_name from pros where id='${nid}'`)!=="Nick's Fix-It Shop")throw new Error('business name not saved');
 {const sl=sql(`select slug from pros where id='${nid}'`);await nl.goto(B+'/pro/'+sl);if(!/NICK'S FIX-IT SHOP/.test(await nl.textContent('.pco')))throw new Error('business name not in the page header');
  const tx=await nl.textContent('body');if(!/I worked for a licensed contractor for 8 years/.test(tx))throw new Error('the honest description is not on the page');if(!/done by Nick alone/.test(tx))throw new Error('no "done by Nick alone" line');if(!/No contractor license/.test(tx))throw new Error('no license label');
  // every page fades in over 0.28 s (.pagefade): wait until that is over, so a check right after loading does not catch the label
  // half-transparent; any other fading or hiding still fails
  const settled=(ph)=>ph.waitForFunction(()=>[...document.querySelectorAll('.pagefade')].every((e)=>getComputedStyle(e).opacity==='1'),null,{timeout:5000});
  // "shown" = whole (nothing cut inside it, and not cut by a parent that clips what sticks out of it: overflow other than visible,
  // up to the first fixed box, whose parents do not clip it), really painted (not hidden, and not faded by itself or by a parent),
  // and nothing is drawn over it: its middle and both ends of its pill are the label itself (a wide photo once covered its right
  // end on a tablet while the middle was free). Codex review 29: every letter is checked, not only the label as a whole:
  // - each piece of text: faded by its own boxes and every box above it, up to the page root, multiplied (0.6 x 0.6 = 0.36 fails);
  //   colour and text fill seen through by a painted pixel, so any colour format counts (oklch(0% 0 0 / 0) is see-through), and
  //   multiplied by that fading (Codex review 30: opacity 0.6 with a colour at 0.6 is 0.36, see-through);
  //   no clip-path or mask on the boxes between the text and the label, no mask above it (the page uses masks only on photos),
  //   and not cut by a box inside the label that clips what sticks out of it
  // - each letter: not shrunk below 8 px on the screen (a transform can shrink it), and the top thing at its middle is that very
  //   text (a box inside the label laid over the words is found there, even without pointer events)
  // - and the letters reach the screen: see "seen" below
  // Returns what is wrong ('' when shown) and, for "seen", every letter and digit (Codex review 30: a layer over a few letters
  // between the first, middle and last one is found too; a dot or a sign is too small to compare, and its hit test is enough).
  const why=(e)=>{
   const cv=document.createElement('canvas');cv.width=cv.height=1;const cx=cv.getContext('2d',{willReadFrequently:true});
   const alpha=(c)=>{cx.clearRect(0,0,1,1);cx.fillStyle='rgba(0,0,0,0)';cx.fillStyle=c;cx.fillRect(0,0,1,1);return cx.getImageData(0,0,1,1).data[3]/255;};
   const fade=(x)=>{let o=1;for(;x;x=x.parentElement){const c=getComputedStyle(x);o*=Number(c.opacity);for(const m of c.filter.matchAll(/opacity\(([\d.]+)(%?)\)/g))o*=parseFloat(m[1])/(m[2]?100:1);}return o;};
   const masked=(c)=>(c.maskImage||'none')!=='none'||(c.webkitMaskImage||'none')!=='none';
   const out=(q,p)=>q.left<p.left-1||q.right>p.right+1||q.top<p.top-1||q.bottom>p.bottom+1;
   const r=e.getBoundingClientRect(),ce=getComputedStyle(e),boxes=[];
   if(ce.visibility!=='visible')return {err:'hidden'};
   if(e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1)return {err:'cut inside itself'};
   if(fade(e)<=0.5)return {err:'faded to '+fade(e).toFixed(2)};
   for(let x=e.parentElement,fixed=ce.position==='fixed';x&&x!==document.documentElement;x=x.parentElement){const c=getComputedStyle(x),p=x.getBoundingClientRect();
    if(masked(c))return {err:'a mask on a box above it'};
    if(!fixed&&(c.overflowX!=='visible'&&(r.left<p.left-1||r.right>p.right+1)||c.overflowY!=='visible'&&(r.top<p.top-1||r.bottom>p.bottom+1)))return {err:'cut by a parent'};
    if(c.position==='fixed')fixed=true;}
   const pe=document.createElement('style');pe.textContent='*,*::before,*::after{pointer-events:auto!important}';document.head.appendChild(pe);
   try{
    const tw=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
    for(let n=tw.nextNode();n;n=tw.nextNode()){if(!n.data.trim())continue;const el=n.parentElement,c=getComputedStyle(el);
     if(c.visibility!=='visible')return {err:'hidden words'};
     if(fade(el)<=0.5)return {err:'words faded to '+fade(el).toFixed(2)};
     {const f=fade(el);if(f*alpha(c.color)<0.5||f*alpha(c.webkitTextFillColor||c.color)<0.5)return {err:'see-through letters'};}
     if(parseFloat(c.fontSize)<8)return {err:'tiny letters'};
     const nr=document.createRange();nr.selectNodeContents(n);const rs=[...nr.getClientRects()].filter((q)=>q.width>0);
     if(!rs.length||rs.some((q)=>out(q,r)))return {err:'words outside the label'};
     for(let x=el;x&&x!==e.parentElement;x=x.parentElement){const xc=getComputedStyle(x),p=x.getBoundingClientRect();
      if(xc.clipPath!=='none'||masked(xc))return {err:'clipped or masked words'};
      if((xc.overflowX!=='visible'||xc.overflowY!=='visible')&&rs.some((q)=>out(q,p)))return {err:'words cut by a box inside the label'};}
     let line=null;const lines=[];
     for(let i=0;i<n.length;i++){if(/\s/.test(n.data[i]))continue;const gr=document.createRange();gr.setStart(n,i);gr.setEnd(n,i+1);
      const q=[...gr.getClientRects()].find((k)=>k.width>0&&k.height>0);if(!q)return {err:'"'+n.data[i]+'" is not drawn'};
      if(q.height<8)return {err:'letters shrunk to '+q.height.toFixed(1)+' px'};
      const x=q.left+q.width/2,y=q.top+q.height/2,cp=document.caretRangeFromPoint(x,y);
      if(document.elementFromPoint(x,y)!==el||!cp||cp.startContainer!==n)return {err:'something is drawn over "'+n.data[i]+'"'};
      if(!line||Math.abs(y-line.y)>q.height/2)lines.push(line={y,g:[]});line.g.push({x:q.left-r.left,y:q.top-r.top,w:q.width,h:q.height,c:n.data[i]});}
     for(const l of lines)boxes.push(...l.g.filter((k)=>/[\p{L}\p{N}]/u.test(k.c)));}
    if(!boxes.length)return {err:'no words'};
    if(![[r.left+r.width/2,r.top+r.height/2],[r.left+3,r.top+r.height/2],[r.right-3,r.top+r.height/2]].every(([x,y])=>{const hit=document.elementFromPoint(x,y);return !!hit&&(hit===e||e.contains(hit));}))return {err:'something is drawn over the pill'};
   }finally{pe.remove();}
   return {err:'',boxes};};
  // "seen" = shown (above), and the letters really reach the screen: a picture of the label with its words and one with its
  // words made transparent differ at every letter and digit. A layer drawn over the words (also the label's own ::before or
  // ::after, which a hit test reports as the label itself), a mask, a colour equal to the background or anything else that hides
  // them leaves those spots the same. Only the letters' own paint is made transparent (fill, outline, shadow), not the colour
  // (Codex review 30): a background, border or shadow drawn in the text colour (currentColor) stays the same in both pictures, so
  // it cannot make hidden words look seen. Returns what is wrong, '' when seen.
  const seen=async(ph,loc)=>{const w=await loc.evaluate(why).catch((x)=>({err:'check failed: '+x.message}));if(w.err)return w.err;
   const shot=()=>loc.screenshot({animations:'disabled',caret:'hide',scale:'css'});
   await loc.evaluate((e)=>e.setAttribute('data-probe-words',''));const a=await shot();
   const st=await ph.addStyleTag({content:'[data-probe-words],[data-probe-words] *{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important;transition:none!important}'});
   let b;try{b=await shot();}finally{await st.evaluate((s)=>s.remove());await loc.evaluate((e)=>e.removeAttribute('data-probe-words'));}
   const bad=await ph.evaluate(async ({a,b,boxes})=>{
    const px=async(s)=>{const bm=await createImageBitmap(new Blob([Uint8Array.from(atob(s),(k)=>k.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(bm.width,bm.height).getContext('2d');c.drawImage(bm,0,0);return c.getImageData(0,0,bm.width,bm.height);};
    const A=await px(a),B=await px(b),miss=[];if(A.width!==B.width||A.height!==B.height)return ['the label moved'];
    for(const g of boxes){let n=0;for(let y=Math.max(0,Math.floor(g.y)-1);y<Math.min(A.height,Math.ceil(g.y+g.h)+1);y++)for(let x=Math.max(0,Math.floor(g.x));x<Math.min(A.width,Math.ceil(g.x+g.w));x++){const i=(y*A.width+x)*4;
      if(Math.max(Math.abs(A.data[i]-B.data[i]),Math.abs(A.data[i+1]-B.data[i+1]),Math.abs(A.data[i+2]-B.data[i+2]))>=40)n++;}
     if(n<3)miss.push(g.c);}
    return miss;},{a:a.toString('base64'),b:b.toString('base64'),boxes:w.boxes});
   return bad.length?'letters not seen on the screen: '+bad.join(' '):'';};
  // on a phone the "no license" label is on the first screen, right under the business name and beside the photo, not under it (California asks the ad to say it)
  // and really shown there: the words in the page are not enough (a narrow box could cut them, or the label could be faded)
  {const pc=await b.newContext({...devices['iPhone 13']});const ph=await pc.newPage();await ph.goto(B+'/pro/'+sl);await settled(ph);const tag=ph.locator('.pf-hero .hchip .lic-tag.none:has-text("No contractor license")');
   if((await tag.innerText()).replace(/\s+/g,' ').trim()!=='No contractor license · jobs under $1,000')throw new Error('the phone label does not show the whole "No contractor license · jobs under $1,000": '+await tag.innerText());
   {const w=await seen(ph,tag);if(w)throw new Error('the phone label is cut, faded or covered ('+w+'): '+JSON.stringify(await tag.boundingBox()));}
   const bb=await tag.boundingBox(),vh=ph.viewportSize().height;if(!bb||bb.y<0||bb.y+bb.height>vh)throw new Error('the no-license label is not on the first phone screen: '+JSON.stringify(bb)+' / '+vh);
   const fb=await ph.locator('.pf-hero .figcol').boundingBox();if(!fb||bb.x+bb.width>fb.x+1)throw new Error('the no-license label runs under the photo on a phone: '+JSON.stringify(bb)+' / photo '+JSON.stringify(fb));
   if(await ph.locator('.tchips .lic-tag').count())throw new Error('the no-license label is shown twice on the page');
   // ...and not hidden under the bar fixed at the bottom of the screen
   const sb=await ph.locator('.stick3').boundingBox();if(!sb||bb.y+bb.height>sb.y)throw new Error('the no-license label is under the bottom bar: '+JSON.stringify(bb)+' / bar '+JSON.stringify(sb));await pc.close();}
  // the bottom bar says it too, whole, also on phones held sideways (where the label under the name is below the bar or the screen)
  for(const dn of ['iPhone 13','iPhone 13 landscape','iPhone SE landscape','Pixel 5 landscape']){const pc=await b.newContext({...devices[dn]});const ph=await pc.newPage();await ph.goto(B+'/pro/'+sl);await settled(ph);
   const lic=ph.locator('.stick3 .s3-lic.none');const vs=ph.viewportSize();const lb=await lic.boundingBox();
   // whole = not cut at the right, top or bottom (inside itself or by the line it sits in), and seen (above: really painted, not
   // faded by itself or by a parent such as the bar's line, nothing drawn over it, and every line's letters reach the screen)
   const whole=await lic.evaluate((e)=>{const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();
     return r.right<=p.right+1&&r.left>=p.left-1&&r.top>=p.top-1&&r.bottom<=p.bottom+1&&r.height>=8;}).catch(()=>false);const vis=whole?await seen(ph,lic):'not whole';
   if(!lb||lb.y<0||lb.y+lb.height>vs.height||lb.x<0||lb.x+lb.width>vs.width||vis||!/No contractor license/.test(await lic.innerText()))throw new Error(dn+': the bottom bar does not show the whole "No contractor license": '+JSON.stringify(lb)+' / '+JSON.stringify(vs)+' '+(vis||'whole and seen'));
   await pc.close();}
  // on a tablet the text column beside the photo is narrow: the label wraps inside its pill and never runs into the photo, also in
  // Spanish and Russian, where it is longest
  // (the whole label, with the $1,000 limit: a shorter label would fit more easily but say less)
  const LBL={es:'Sin licencia de contratista · trabajos de menos de $1,000',ru:'Без лицензии подрядчика · работы до $1,000',en:'No contractor license · jobs under $1,000'};
  for(const [lang,w,h] of [['es',768,1024],['es',820,1180],['es',761,900],['ru',768,1024],['en',768,1024]]){
   const pc=await b.newContext({viewport:{width:w,height:h}});await pc.addCookies([{name:'lang',value:lang,url:B}]);const ph=await pc.newPage();await ph.goto(B+'/pro/'+sl);await settled(ph);
   const tag=ph.locator('.pf-hero .hchip .lic-tag.none');const bb=await tag.boundingBox();const fb=await ph.locator('.pf-hero .figcol').boundingBox();
   const vis=await seen(ph,tag);const tx=await tag.innerText();
   if(!bb||!fb||vis||tx.replace(/\s+/g,' ').trim()!==LBL[lang]||bb.x+bb.width>fb.x+1||bb.y<0||bb.y+bb.height>h)throw new Error(lang+' '+w+'x'+h+': the no-license label is cut or runs into the photo: '+JSON.stringify(bb)+' / photo '+JSON.stringify(fb)+' '+(vis||'seen')+' "'+tx+'"');
   await pc.close();}
  // on a short laptop window (no bottom bar there) the label under the name is on the first screen, even with a long business name
  // that takes four lines in big letters: the label stands right under the name, above the business name
  sql(`update pros set business_name='Bay Area Home Repair and Kitchen and Bathroom Remodeling' where id='${nid}'`);
  for(const [w,h] of [[1280,500],[1280,600],[1366,620],[1024,500],[1920,600]]){const pc=await b.newContext({viewport:{width:w,height:h}});const ph=await pc.newPage();await ph.goto(B+'/pro/'+sl);await settled(ph);
   if(!/BATHROOM REMODELING/.test(await ph.textContent('.pco')))throw new Error('the long business name is not in the page header');
   const tag=ph.locator('.pf-hero .hchip .lic-tag.none:has-text("No contractor license")');const bb=await tag.boundingBox();
   const vis=await seen(ph,tag);
   if(!bb||bb.y<0||bb.y+bb.height>h||vis)throw new Error(w+'x'+h+': the no-license label is not on the first screen with a long business name: '+JSON.stringify(bb)+' '+(vis||'seen'));
   await pc.close();}
  sql(`update pros set business_name='Nick''s Fix-It Shop' where id='${nid}'`);
  const ld=JSON.parse(await nl.locator('script[type="application/ld+json"]').first().textContent());if(ld.name!=="Nick's Fix-It Shop"||ld.founder?.name!=='Nick Solo')throw new Error('structured data: '+ld.name+' / '+JSON.stringify(ld.founder));
  const vc=await (await nl.request.get(B+'/api/vcard/'+sl)).text();if(!vc.includes("ORG:Nick's Fix-It Shop"))throw new Error('vCard has no business name');
  await nl.goto(B+'/search?trade=plumbing');const card=nl.locator('.card.pc:has-text("Nick\'s Fix-It Shop")').first();if(!(await card.count()))throw new Error('business name not on the search card');
  if(!/No contractor license/.test(await card.textContent()))throw new Error('no license label on the search card');
  // two independent pros now: they can be compared side by side (the company cannot), with the prices they set themselves
  await a.goto(B+'/search?svc=faucet-replacement&sf=1');await a.waitForSelector('.cmp-t');
  if((await a.locator('.pc-wrap[data-kind=pro] .cmp-t input').count())!==2||await a.locator('.pc-wrap[data-kind=co] .cmp-t').count())throw new Error('compare boxes: one for each of the two pros and none for the company expected');
  await a.check('.cmp-t input >> nth=0');await a.check('.cmp-t input >> nth=1');await a.click('.cmp-bar a.btn');await a.waitForURL(/\/compare\?p=.*svc=faucet-replacement/);await a.waitForSelector('.cmp-table');
  {const tb=await a.textContent('.cmp-table');await noUsual(a,'the comparison');if(!/Max Solo/.test(tb)||!/Nick Solo/.test(tb)||!/\$400/.test(tb)||!/Price on request/.test(tb))throw new Error('the comparison does not show the two pros with their own prices: '+tb.slice(0,400));}
  await a.evaluate(()=>localStorage.removeItem('nf_cmp'));
  await nl.goto(B+'/callback?pro='+sl);await nl.waitForSelector('.lic-tag.none:has-text("No contractor license")');
  await nl.goto(B+'/account/card');await nl.waitForSelector('.bc-who:has-text("Nick\'s Fix-It Shop")');await nl.waitForSelector('.bc-nolic:has-text("No contractor license")');
  await nl.screenshot({path:__dirname+'/out-solo-card.png'});
  // the short address is printed on the card: it never says "licensed" (the old one stays)
  await nl.fill('input[name=handle]','nick-licensed');await nl.click('button:has-text("Save address")');await nl.waitForSelector('.err:has-text("Your short address cannot say")');
  if(sql(`select slug from pros where id='${nid}'`)!==sl)throw new Error('a short address that claims a license was saved');}
 step('a one-person business without a license: "Licensed" in its business name is refused under the field, on the button and by the server; the form also catches L1c, L1c1045001, C.S.L.B., hidden characters and B0nded (the database test covers the server for them); a person\'s name never says it (form); look-alike letters and a two-letter name stop the button; the description cannot say it (form and server) and cannot use letters that only look Latin, while honest words pass ("Not licensed", "worked for a licensed contractor", "no contract"); the short address cannot say it; the business name shows on its page with "done by Nick alone" and, on a phone\'s first screen, the "No contractor license" label right under it and beside the photo, on the search card, in Google data and the vCard and on the card preview, and the page, search card, call-back page and card say there is no license; Max and Nick are compared side by side, each with his own price or "Price on request"');
 if(sql(`select coalesce(license_no,'none') from pros where id='${nid}'`)!=='none')throw new Error('unlicensed pro not created');
 step('a plumber without a license can join for jobs under $1,000; a kitchen sink at $775 is fine, $1,200 turns red; with a water heater replacement ticked the button is dimmed and says why');
 {const mn=await user(b,'mini@test.local','Mia Minimal');await mn.goto(B+'/join/pro');await mn.fill('input[name=name]','Mia Minimal');
  await mn.waitForSelector('.submit-wrap.blocked',{timeout:10000});if(await mn.locator('.draft-note').count())throw new Error('fresh form says a draft was kept');
  await mn.hover('.submit-wrap');await mn.waitForSelector('.submit-tip:visible');if(!/Terms of Use/.test(await mn.textContent('.submit-tip')))throw new Error('tooltip does not say what is missing');
  await mn.locator('.sa-map').scrollIntoViewIfNeeded();const box=await mn.locator('.sa-map').boundingBox();await mn.mouse.click(box.x+box.width/2,box.y+box.height/2);await mn.waitForFunction(()=>(document.querySelector('input[name=service_polygon]')?.value||'').length>10);
  await mn.setInputFiles('.drop input[multiple]',IMG('face'));await mn.waitForSelector('input[name=work_url]',{state:'attached',timeout:60000});
  await mn.reload();await mn.waitForFunction(()=>(document.querySelector('input[name=service_polygon]')?.value||'').length>10,null,{timeout:15000});await mn.waitForSelector('input[name=work_url]',{state:'attached',timeout:15000});
  // Codex review 16: Saturday is off in a new form; turned on with its own hours, it keeps them after a reload (not 8 to 6)
  if(await mn.isChecked('input[name=day_6]'))throw new Error('Saturday is on in a new form');
  await mn.click('input[name=day_6]');await mn.fill('input[name=start_6]','10:00');await mn.fill('input[name=end_6]','14:00');await mn.waitForTimeout(400);
  await mn.reload();await mn.waitForSelector('.draft-note');
  await mn.waitForFunction(()=>document.querySelector('input[name=start_6]')?.value==='10:00'&&document.querySelector('input[name=end_6]')?.value==='14:00',null,{timeout:10000})
   .catch(async()=>{throw new Error('Saturday lost its hours after a reload: '+await mn.evaluate(()=>[document.querySelector('input[name=day_6]')?.checked,document.querySelector('input[name=start_6]')?.value,document.querySelector('input[name=end_6]')?.value].join(' ')));});
  await mn.click('input[name=day_6]');await mn.waitForTimeout(300);if(await mn.isChecked('input[name=day_6]'))throw new Error('Saturday stayed on');
  await mn.fill('textarea[name=bio]','Soy plomero con 10 años de experiencia');await mn.hover('.submit-wrap');await mn.waitForSelector('.submit-tip:visible:has-text("English")');await mn.fill('textarea[name=bio]','');
  await mn.click('.trade-req .add-own');await mn.fill('.trade-req input','жопа');await mn.waitForSelector('.trade-req .err');
  if(await mn.locator('.trade-req button:has-text("Add")').isEnabled())throw new Error('rude trade can be added');
  await mn.fill('.trade-req input','Roofing');await mn.click('.trade-req button:has-text("Add")');
  await mn.waitForSelector('.own-trade input:checked');await mn.click('.custom-svcs button:has-text("Add a category")');await mn.fill('.cs-cat-h input','Repairs');
  await mn.click('.cs-cat button:has-text("Add a job")');await mn.fill('.cs-cat input[name=custom_name]','Sh1t removal');await mn.waitForSelector('.submit-wrap.blocked');await mn.hover('.submit-wrap');await mn.waitForSelector('.submit-tip:visible:has-text("rude")');
  await mn.fill('.cs-cat input[name=custom_name]','Shingle repair');await mn.fill('.cs-cat input[name=custom_price]','450');
  // Codex review 20: renaming a category through another category's name moves only its own jobs
  {await mn.click('.custom-svcs button:has-text("Add a category")');await mn.locator('.cs-cat-h input').nth(1).fill('Gutters');
   await mn.locator('.cs-cat').nth(1).locator('button:has-text("Add a job")').click();
   await mn.locator('.cs-cat').nth(1).locator('input[name=custom_name]').fill('Gutter cleaning');await mn.locator('.cs-cat').nth(1).locator('input[name=custom_price]').fill('200');
   const groups=async()=>(await mn.$$eval('.cs-cat',(els)=>els.map((e)=>(e.querySelector('.cs-cat-h input')?.value??'')+':'+[...e.querySelectorAll('input[name=custom_name]')].map((x)=>x.value).join('+')))).join('|');
   // Codex reviews 21 and 23: what the form would send (FormData, paired by position as the server does, and marked as changed so
   // the server saves it), not what the boxes show
   const sent=async()=>mn.$eval('.cs-row',(r)=>{const fd=new FormData(r.closest('form'));const n=fd.getAll('custom_name'),c=fd.getAll('custom_cat');return (fd.get('custom_edit')==='1'?'':'(not marked as changed) ')+n.map((x,i)=>x+'='+(c[i]??'?')).join('|');});
   const cat1=mn.locator('.cs-cat-h input').first();await cat1.fill('Gutters');await mn.waitForSelector('.cs-cat-msg:has-text("A category above has this name")');
   // Codex review 22: while the two names are the same, both jobs are shown and sent under the first one (the hidden field too)
   if(await groups()!=='Gutters:Shingle repair+Gutter cleaning|Gutters:')throw new Error('two categories with one name are not shown as one: '+await groups());
   if(await sent()!=='Shingle repair=Gutters|Gutter cleaning=Gutters')throw new Error('two categories with one name are not sent as one: '+await sent());
   await cat1.fill('Gutters and roofs');
   if(await groups()!=='Gutters and roofs:Shingle repair|Gutters:Gutter cleaning')throw new Error('renaming a category through another one\'s name moved its jobs: '+await groups());
   if(await sent()!=='Shingle repair=Gutters and roofs|Gutter cleaning=Gutters')throw new Error('the form sends the jobs under other categories: '+await sent());
   // a third category is removed with its job; the two renamed ones are saved below (checked in the database)
   await mn.click('.custom-svcs button:has-text("Add a category")');await mn.locator('.cs-cat-h input').nth(2).fill('Fences');
   await mn.locator('.cs-cat').nth(2).locator('button:has-text("Add a job")').click();await mn.locator('.cs-cat').nth(2).locator('input[name=custom_name]').fill('Fence fix');
   await mn.locator('.cs-cat').nth(2).locator('.cs-cat-h .cs-del').click();
   if(await groups()!=='Gutters and roofs:Shingle repair|Gutters:Gutter cleaning')throw new Error('the third category was not removed with its job: '+await groups());
   if(await sent()!=='Shingle repair=Gutters and roofs|Gutter cleaning=Gutters')throw new Error('the form sends a removed category\'s job: '+await sent());}
  for(let i=0;i<20&&sql("select count(*) from trade_requests where name='Roofing'")!=='1';i++)await mn.waitForTimeout(250);
  if(sql("select count(*) from trade_requests where name='Roofing'")!=='1')throw new Error('own trade not sent to the admin list');
  await mn.check('input[name=agree]');await mn.waitForSelector('.submit-wrap:not(.blocked)',{timeout:5000});
  if(!/only jobs under \$1,000/.test(await mn.textContent('label.agree')))throw new Error('agree text still claims a license');
  await mn.click('button:has-text("Create my profile")');await mn.waitForURL(/account/);await mn.waitForSelector('.todo-card');
  if(sql("select trade||'/'||custom_trade from pros where display_name='Mia Minimal'")!=='other/Roofing')throw new Error('own trade not saved');
  {const got=sql("select string_agg(c.category||':'||c.name||':'||c.price::int, '|' order by c.id) from pro_custom_services c join pros p on p.id=c.pro_id where p.display_name='Mia Minimal'");
   if(got!=='Gutters and roofs:Shingle repair:450|Gutters:Gutter cleaning:200')throw new Error('own category jobs not saved under their renamed categories: '+got);}
  {const sl=sql("select slug from pros where display_name='Mia Minimal'");await mn.goto(B+'/pro/'+sl);const tx=await mn.textContent('body');if(!/ROOFING/.test(tx)||!/Gutters and roofs/.test(tx)||!/Shingle repair/.test(tx)||!/Gutter cleaning/.test(tx))throw new Error('own trade or category not on the page');
   // Codex review 22: each job stands under its own category's heading on the public page
   const under=await mn.$$eval('h3.own-cat',(hs)=>hs.map((h)=>h.textContent+':'+[...h.parentElement.querySelectorAll('.prow span')].map((x)=>x.textContent).join('+')).join('|'));
   if(under!=='Gutters and roofs:Shingle repair|Gutters:Gutter cleaning')throw new Error('a job is shown under another category on the page: '+under);}
  if(sql("select count(*) from pros p where display_name='Mia Minimal' and photo_url is null and service_polygon is not null and exists(select 1 from pro_photos w where w.pro_id=p.id)")!=='1')throw new Error('minimal pro not saved with map and work photo');
  step('a pro signs up with just a name and trade: the button is dimmed and explains what is missing; map and work photos survive a reload, and so does Saturday turned on with its own hours; account lists what to fill in later; added an own trade (Roofing) with a category and a job, shown on the page; a category renamed through another one\u2019s name keeps only its own jobs (while the names are the same both jobs are shown and sent under the first), the form sends each job under its category and both renamed categories are saved, each job under its own heading on the page, a removed category takes its job with it; a rude trade name and a rude job name are refused; a Spanish bio blocks the button (English only)');}
 {sql("delete from pro_contacts");await s.goto(B+'/friends?tab=friends&find=Tom');await s.click('.fr-row:has-text("Tom Tech") button:has-text("Add")');await s.waitForSelector('.fr-row:has-text("Tom Tech") button:has-text("Take back")');
  await t.goto(B+'/friends?tab=friends');await t.click('.fr-box:has-text("Friend requests") .fr-row:has-text("Max Solo") button:has-text("Accept request")');await t.waitForSelector('.fr-box:not(.pulse-green) .fr-row:has-text("Max Solo") button:has-text("Message")');
  await t.goto(B+'/friends?new=1');await t.fill('textarea[name=body]','Private note for my pro friends');await t.click('form:has(textarea[name=body]) button:has-text("Post")');await t.waitForSelector('.post:has-text("Private note for my pro friends") .badge:has-text("Friends only")');
  await s.goto(B+'/friends');await s.waitForSelector('.post:has-text("Private note for my pro friends")');
  const ts=sql("select slug from pros where display_name='Tom Tech'");await c.goto(B+'/'+ts);if(/Private note for my pro friends/.test(await c.textContent('body')))throw new Error('a client sees a friends-only post');
  await c.goto(B+'/feed');if(/Private note for my pro friends/.test(await c.textContent('body')))throw new Error('friends-only post in the public feed');
  step('pro friends: Max finds Tom and asks, Tom accepts → friends; Tom\u2019s friends-only post is in Max\u2019s feed and hidden from clients');}
 {sql("delete from pro_helpers");sql("delete from pro_tips");
  const tr0=sql("select trade||'|'||status from pros where display_name='Tom Tech'").split('|'),mt=sql("select trade from pros where display_name='Max Solo'");
  await s.goto(B+'/friends?tab=helpers&find=Tom');await s.click('.fr-row:has-text("Tom Tech") button:has-text("Add to my list")');await s.waitForSelector('.fr-helper:has-text("Tom Tech")');
  await s.fill('.fr-helper:has-text("Tom Tech") input[name=note]','Good with panels');await s.click('.fr-helper:has-text("Tom Tech") .fr-note button');await s.waitForTimeout(800);
  if(sql("select note from pro_helpers")!=='Good with panels')throw new Error('helper note not saved');
  await t.goto(B+'/friends?tab=helpers');if(/Max Solo/.test(await t.textContent('.fr-main')))throw new Error('helper list is not private');
  sql("update pros set status='verified' where display_name in ('Max Solo','Tom Tech')");sql("update pros set trade='"+mt+"' where display_name='Tom Tech'");
  await s.goto(B+'/friends?tab=stores');/* an empty list opens its form by itself */await s.fill('.fr-tipform input[name=name]','Ferguson Plumbing Supply');await s.fill('.fr-tipform input[name=place]','San Carlos');await s.fill('.fr-tipform textarea[name=note]','Opens at 6am, the pro counter is fast');await s.click('.fr-tipform button');
  await s.waitForSelector('.fr-tip:has-text("Ferguson Plumbing Supply")');
  await s.click('.fr-add summary');await s.fill('.fr-tipform input[name=name]','Хороший магазин');await s.click('.fr-tipform button');await s.waitForSelector('.err:has-text("English")');
  await t.goto(B+'/friends?tab=stores');await t.click('.fr-tip:has-text("Ferguson Plumbing Supply") button[title="I recommend it too"]');await t.waitForSelector('.fr-tip:has-text("Ferguson Plumbing Supply") button[aria-pressed=true]');
  if(sql("select count(*) from pro_tip_votes")!=='1')throw new Error('vote not saved');
  await t.goto(B+'/friends?tab=tools');if(/Ferguson/.test(await t.textContent('.fr-main')))throw new Error('a store is in the tools list');
  sql("update pros set trade='"+(mt==='electrical'?'plumbing':'electrical')+"' where display_name='Tom Tech'");
  await t.goto(B+'/friends?tab=stores');if(/Ferguson/.test(await t.textContent('.fr-main')))throw new Error('another trade sees the tip');
  sql("update pros set trade='"+tr0[0]+"', status='"+tr0[1]+"' where display_name='Tom Tech'");
  step('pros I need: Max keeps Tom in a private list with a note; a store tip is seen and voted by a pro of the same trade, hidden from another trade');}
 {const gc=await b.newContext({viewport:{width:1200,height:900}});const g=await gc.newPage();g.on('pageerror',e=>errs.push('guest '+e.message));
  await g.goto(B+'/book?pro=max');await g.waitForSelector('.day');if(await g.locator('.daypick .tbtn').count())throw new Error('times shown before a day is chosen');
  await g.click('.day:not(:disabled) >> nth=0');await g.click('.daypick .tbtn label >> nth=0');
  await g.fill('input[name=address]','1399 El Camino');await g.click('.addr-list li >> nth=0');if(!/San Mateo, CA 94401/.test(await g.inputValue('input[name=address]')))throw new Error('address suggestion not used');
  await g.fill('input[name=g_name]','Gina Guest');await g.fill('input[name=g_email]','gina@test.dev');await g.fill('input[name=phone]','(650) 555-0199');await g.check('input[name=g_agree]');
  // a request says what the job is: the button stays on the form until a job is chosen or described
  await g.click('button:has-text("Get a code by email")');await g.waitForSelector('[role=alert]:has-text("job")');if(await g.locator('.code-step').count())throw new Error('a request without a job went on to the code');await g.selectOption('select[name=svc]','faucet-replacement');
  await g.click('button:has-text("Get a code by email")');await g.waitForSelector('.code-step input');{const k=await code('gina@test.dev');await g.fill('.code-step input',k.slice(0,5));if(!(await g.isDisabled('.code-step > button.btn')))throw new Error('code button active with 5 digits');await g.locator('.code-step input').pressSequentially(k.slice(5));}
  await g.waitForURL(/orders\/[0-9a-f-]{36}/);{const ph=sql("select a.phone||'|'||(coalesce(b.notes,'') ~ '650') from booking_address a join bookings b on b.id=a.booking_id where b.client_id=(select id from profiles where full_name='Gina Guest')");if(!/650.*555.*0199\|false/.test(ph))throw new Error('the guest\u2019s phone must be kept apart until the visit is confirmed: '+ph);}
  await g.goto(B+'/book?pro=max');await g.selectOption('select[name=svc]','__other');await g.waitForSelector('.other-note');if(await g.locator('.daypick:visible').count())throw new Error('calendar shown for a job that is not in the list');
  await g.fill('textarea[name=notes]','Need a custom copper rain chain installed on the porch.');await g.selectOption('select[name=city]','San Mateo');await g.click('button:has-text("Send to Max")');await g.waitForURL(/messages\/[0-9a-f-]{36}/);
  const gconv=g.url().match(/messages\/([0-9a-f-]{36})/)[1];await s.goto(B+'/messages/'+gconv);await s.waitForSelector('text=rain chain');await s.click('button:has-text("Send a quote")');await s.fill('.quoteform input[name=title]','Install rain chain');
  await s.fill('.quoteform .qline >> nth=0 >> input[name=label]','Labor');await s.fill('.quoteform .qline >> nth=0 >> input[name=amount]','180');await s.selectOption('.quoteform select[name=hrs]','2');await s.click('.quoteform button:has-text("Send quote")');
  await g.reload();await g.waitForSelector('.quote:has-text("2 hours")');await g.click('button:has-text("Accept quote")');await g.click('button:has-text("Yes, accept")');await g.waitForURL(/orders\//);await g.waitForSelector('.daypick .day');await gc.close();
  step('guest books without leaving the form (day → time, address suggestion, email code: the button waits for 6 digits and the 6th digit sends it); job not in the list → no calendar → quote with price and duration → calendar');}
 {const an=await b.newPage();
  await s.goto(B+'/account/work');await s.fill('form:has(input[name=call_from]) input[name=phone]','(650) 555-0142');await s.check('input[name=call_from][value=clients]');await s.check('input[name=hide_paused]');await s.click('form:has(input[name=call_from]) button:has-text("Save")');await s.waitForSelector('form:has(input[name=call_from]) .okmsg');
  if(sql("select coalesce(public_phone,'none')||'|'||call_from||'|'||(select phone from pro_client_phone where pro_id=pros.id) from pros where display_name='Max Solo'")!=='none|clients|(650) 555-0142')throw new Error('clients-only phone not saved apart');
  await an.goto(B+'/pro/max');if(/555-0142/.test(await an.content()))throw new Error('a visitor sees the clients-only phone');
  await s.check('input[name=call_from][value=all]');await s.click('form:has(input[name=call_from]) button:has-text("Save")');await s.waitForTimeout(900);
  await an.goto(B+'/pro/max');await an.waitForSelector('a[href^="tel:"]');if(!/Calls: /.test(await an.textContent('.callrow')))throw new Error('call hours not shown');
  const acc=sql("select accepting from pros where display_name='Max Solo'");sql("update pros set accepting=false, paused_until=null where display_name='Max Solo'");
  await an.goto(B+'/pro/max');if(await an.locator('a[href^="tel:"]').count())throw new Error('call button shown while not taking jobs');await an.waitForSelector('text=is not taking calls right now');
  await an.goto(B+'/search');if(/Max Solo/.test(await an.textContent('main')))throw new Error('paused pro who asked to hide is in the search');
  sql("update pros set accepting="+(acc==='t'?'true':'false')+", hide_paused=false where display_name='Max Solo'");await an.close();
  step('calls: clients-only phone is kept apart and hidden from visitors; call hours follow the schedule; no calls and no search while not taking jobs');}
 {const an=await b.newPage();an.on('pageerror',e=>errs.push('anon '+e.message));
  // three ways in and nothing else to decide: the search, the four trades and the house (the chips of common problems and the
  // link to the page of prices are gone)
  await an.goto(B+'/');if(await an.locator('.quick-chip').count()||await an.locator('main a[href^="/services"]').count())throw new Error('the old problem chips or a link to the prices are still on the home page');
  if((await an.locator('main form.sbox').count())!==1||(await an.locator('.tstart-row.ts-all .tstart-t').count())!==4||!(await an.locator('section.house#house').count()))throw new Error('one of the three ways to a pro is missing on the home page');
  // a problem in the client's words is offered as a job while they type
  await an.fill('form.sbox input[name=q]','leak under sink');await an.click('.sugg [role=option]:has-text("Under-sink leak repair")');await an.waitForURL(/svc=under-sink-leak-repair/);await an.waitForSelector('h1:has-text("Under-sink leak repair")');
  // the question "where is the water coming from?" still opens by its address
  await an.goto(B+'/search?ask=leak');await an.click('.askwhere .chip:has-text("Under a sink")');await an.waitForURL(/svc=under-sink-leak-repair/);
  await an.goto(B+'/search?q=water+under+my+kitchen+sink');await an.waitForSelector('text=What needs doing?');if(!/leak/i.test(await an.textContent('.card:has-text("What needs doing?") .chip >> nth=0')))throw new Error('water under the sink does not suggest a leak repair first');
  await an.goto(B+'/pro/max/jobs');await an.waitForSelector('.jh');const jr=Number(sql("select count(*) from pro_jobs((select id from pros where slug='max'),60) where rating is not null"));if(/★/.test(await an.textContent('.jh-stats'))!==(jr>=3))throw new Error('job history: the average shows only from 3 rated jobs ('+jr+')');
  const open=sql("select b.id from bookings b where b.status='done' and b.pro_id is not null and b.client_id=(select id from profiles where full_name='Gina Guest') limit 1");
  const gid=sql("select id from bookings where client_id=(select id from profiles where full_name='Gina Guest') and pro_id is not null and status<>'cancelled' limit 1");
  sql("update bookings set status='confirmed' where id='"+gid+"'");sql("update bookings set status='done' where id='"+gid+"'");
  if(sql("select count(*) from notifications where link='/orders/"+gid+"#rate'")!=='1')throw new Error('no rate note after the job is done');
  const gc=await b.newContext({viewport:{width:1200,height:900}});const g=await gc.newPage();await g.goto(B+'/login');await g.fill('input[type=email]','gina@test.dev');await fetch(MAIL+'/api/v1/messages',{method:'DELETE'});await g.click('button:has-text("Send code")');
  await g.waitForSelector('input[autocomplete=one-time-code]');await g.fill('input[autocomplete=one-time-code]',await code('gina@test.dev'));await g.waitForURL(/account/);
  await g.goto(B+'/orders/'+gid);await g.click('button:has-text("Confirm the job is complete")');await g.waitForSelector('.quick-review');await g.click('.star-pick label >> nth=3');await g.click('.quick-review button:has-text("Post review")');await g.waitForSelector('text=your review is saved');
  if(sql("select overall||'-'||coalesce(punctuality::text,'none') from reviews where booking_id='"+gid+"'")!=='4-none')throw new Error('one-tap review not saved: '+sql("select overall||'-'||coalesce(punctuality::text,'none') from reviews where booking_id='"+gid+"'"));
  {await g.goto(B+'/neighbors');await g.check('input[name=open]');await g.selectOption('select[name=city]','San Carlos');await g.check('input[name=scope][value=city]');await g.click('button:has-text("Save")');await g.waitForSelector('text=Saved. Neighbors are on.');
   await g.goto(B+'/neighbors?ask=1');await g.fill('#ask textarea[name=body]','Somebody to replace an old water heater');await g.click('#ask button:has-text("Ask your neighbors")');await g.waitForURL(/neighbors\/[0-9a-f-]{36}/);const ask=g.url().match(/neighbors\/([0-9a-f-]{36})/)[1];
   await c.goto(B+'/neighbors');await c.click('a[href="/neighbors/'+ask+'"]');await c.waitForSelector('#say');await c.click('.pickpro label:has-text("Max Solo")');await c.fill('#say textarea[name=note]','Came on time, clean work.');await c.click('#say button:has-text("Recommend")');await c.waitForSelector('text=Thank you.');
   if(sql("select count(*) from neighbor_recs where ask_id='"+ask+"'")!=='1'||sql("select count(*) from notifications where link='/neighbors/"+ask+"' and user_id=(select id from auth.users where email='gina@test.dev')")!=='1')throw new Error('recommendation or its note is missing');
   await g.goto(B+'/neighbors/'+ask);const rec=await g.textContent('main');if(!/Max Solo/.test(rec)||!/Anna C\./.test(rec)||/Anna Client/.test(rec))throw new Error('the answer of a neighbor is wrong: '+rec.slice(0,300));
   await an.goto(B+'/pro/max');const nb=await an.textContent('#neighbors');if(!/1 neighbor recommends Max/.test(nb)||!/San Carlos/.test(nb)||/Anna|Gina/.test(nb))throw new Error('the pro page: '+nb);
   await an.goto(B+'/neighbors/'+ask);if(/water heater/.test(await an.textContent('main')))throw new Error('a guest read a question to neighbors');}
  const np=await b.newContext({viewport:{width:1200,height:900}});const n2=await np.newPage();await n2.goto(B+'/login');await n2.fill('input[type=email]','steps@test.dev');await n2.click('button:has-text("Send code")');
  await n2.waitForSelector('input[autocomplete=one-time-code]');await n2.fill('input[autocomplete=one-time-code]',await code('steps@test.dev'));await n2.waitForURL(/account/);
  await n2.goto(B+'/join/pro');await n2.waitForSelector('.fsteps:has-text("Step 1 of")');await n2.click('.fsteps button:has-text("Next")');await n2.waitForSelector('.fsteps:has-text("Step 2 of")');
  await an.close();await gc.close();await np.close();
  step('home has three ways in (search, trades, house) instead of the chips of common problems; job history page; a done job sends a rate note; after confirming it, one tap on a star posts the review; pro form shows steps');}
 {const an=await b.newPage();an.on('pageerror',e=>errs.push('anon '+e.message));
  await an.goto(B+'/pro/max');await an.waitForSelector('a.lic-tag.ok[href*="cslb.ca.gov"]');
  const un=sql("select slug from pros where license_status<>'verified' and company_id is null and status='verified' and is_demo is not true limit 1");
  if(un){await an.goto(B+'/pro/'+un);await an.waitForSelector('.lic-tag.none:has-text("No contractor license")');}
  await s.goto(B+'/account/profile');await s.fill('input[name=business_name]','Max Licensed Plumbing');if(await s.locator('label .err:has-text("only licensed contractors")').count())throw new Error('claim warning for a checked license');
  await s.click('button:has-text("Save changes")');await s.waitForSelector('.okmsg');if(sql("select business_name from pros where slug='max'")!=='Max Licensed Plumbing')throw new Error('licensed pro business name not saved');
  await an.goto(B+'/pro/max');if(!/MAX LICENSED PLUMBING/.test(await an.textContent('.pco')))throw new Error('business name not on the licensed pro page');
  // a person's name never says it, even with a checked license (the license is its own badge)
  await s.goto(B+'/account/profile');const mxName=await s.inputValue('input[name=name]');await s.fill('input[name=name]','Max Licensed');await s.waitForSelector('label:has(input[name=name]) .err:has-text("Your name cannot say")');
  await s.fill('input[name=name]',mxName);await s.waitForSelector('label:has(input[name=name]) .err',{state:'detached'});
  // when the license is no longer checked, clients do not see a business name that says "Licensed", and the form says why
  // the same for a description written while licensed
  const mxLic=sql("select license_status from pros where slug='max'"),mxBio=sql("select coalesce(bio,'') from pros where slug='max'");
  sql("drop table if exists e2e_skill_keep; create table e2e_skill_keep as select id, skills from pros where slug='max'");
  sql("update pros set bio='Licensed and bonded plumber, 20 years.', skills=array['Repipes, Licensed'] where slug='max'");sql("update pros set license_status='expired' where slug='max'");
  try{await an.goto(B+'/pro/max');const pc=await an.textContent('.pco');if(/LICENSED/.test(pc)||!/INDEPENDENT/.test(pc))throw new Error('expired license still shows "Licensed": '+pc);
   if((await an.content()).includes('Licensed and bonded plumber'))throw new Error('expired license: the page (or its Google data) still shows the "Licensed" description');
   await s.goto(B+'/account/profile');await s.waitForSelector('label:has(input[name=business_name]) .err:has-text("Clients do not see this business name now")');
   await s.waitForSelector('label:has(textarea[name=bio]) .err:has-text("Clients do not see this text now")');
   // a skill saved another way may hold a comma ("Repipes, Licensed"): the form compares the saved skills one by one, like the server
   await s.waitForSelector('label:has(input[name=skills]) .err:has-text("Clients do not see this text now")');
   await s.fill('input[name=skills]','Repipes, Licensed, Leak detection');await s.waitForSelector('label:has(input[name=skills]) .err:has-text("cannot claim a license")');}
  finally{sql(`update pros set license_status='${mxLic}' where slug='max'`);sql(`update pros set bio='${mxBio.replace(/'/g,"''")}' where slug='max'`);
   sql("update pros p set skills=k.skills from e2e_skill_keep k where p.id=k.id; drop table e2e_skill_keep");
   await s.evaluate(()=>localStorage.removeItem('nf_draft_pro-edit')).catch(()=>{});} // the typed skills were not saved: drop the draft
  // the preview shows a saved skill that holds a comma as one tag, like the page; the languages field takes only languages
  sql("drop table if exists e2e_skill_keep; create table e2e_skill_keep as select id, skills, languages from pros where slug='max'");sql("update pros set skills=array['Repipes, Leak detection','Water heaters'] where slug='max'");
  try{await s.goto(B+'/account/profile');await s.click('button:has-text("Preview my page")');await s.waitForSelector('.pv .tags span');
   const tags=await s.$$eval('.pv .tags span',els=>els.map((e)=>e.textContent.trim()));
   if(!tags.includes('Repipes, Leak detection')||tags.includes('Repipes'))throw new Error('preview splits a saved skill that holds a comma: '+JSON.stringify(tags));
   await s.click('.pv button:has-text("Back to editing")');
   const lw=await s.inputValue('input[name=languages]');await s.fill('input[name=languages]','English, Licensed plumber');await s.waitForSelector('label:has(input[name=languages]) .err:has-text("list only the languages you speak")');
   await s.fill('input[name=languages]',lw);await s.waitForSelector('label:has(input[name=languages]) .err',{state:'detached'});
   // 13 saved skills: the preview shows all 13 like the page (the form saves up to 12 only when the field is changed);
   // an old language entry that holds a comma ("English, Licensed": clients do not see it) stays exactly as saved and
   // does not block saving another field; the preview hides it like the page
   sql("update pros set skills=array['S1','S2','S3','S4','S5','S6','S7','S8','S9','S10','S11','S12','S13'], languages=array['English, Licensed'] where slug='max'");
   await s.goto(B+'/account/profile');await s.waitForTimeout(900);await s.click('button:has-text("Preview my page")');await s.waitForSelector('.pv .tags span');
   const n13=await s.$$eval('.pv .tags span',els=>els.length);const pvText=await s.textContent('.pv');
   if(n13!==13)throw new Error('preview shows '+n13+' of 13 saved skills');
   if(/English/.test(pvText))throw new Error('preview shows part of a hidden language entry');
   await s.click('.pv button:has-text("Back to editing")');
   await s.fill('input[name=years]',String(Number(await s.inputValue('input[name=years]'))||9));await s.click('button:has-text("Save changes")');await s.waitForSelector('.okmsg');
   if(sql("select array_to_string(languages,'|')||' '||cardinality(skills) from pros where slug='max'")!=='English, Licensed 13')throw new Error('saving another field changed the languages or skills: '+sql("select languages, skills from pros where slug='max'"));}
  finally{sql("update pros p set skills=k.skills, languages=k.languages from e2e_skill_keep k where p.id=k.id; drop table if exists e2e_skill_keep");await s.evaluate(()=>localStorage.removeItem('nf_draft_pro-edit')).catch(()=>{});}
  await s.goto(B+'/account/profile');await s.fill('input[name=business_name]','');await s.click('button:has-text("Save changes")');for(let i=0;i<30&&sql("select coalesce(business_name,'') from pros where slug='max'")!=='';i++)await s.waitForTimeout(300);
  if(sql("select coalesce(business_name,'') from pros where slug='max'")!=='')throw new Error('business name not cleared');
  await an.goto(B+'/pro/max');if(!/INDEPENDENT/.test(await an.textContent('.pco')))throw new Error('"Independent" not back after clearing the business name');
  step('a pro with a checked license may write "Licensed" in the business name (never in a person\'s name); after the license lapses clients do not see it (nor a "Licensed" description, also in Google data) and the form says why under each field; clearing it brings back "Independent"; the preview keeps a saved skill with a comma whole and shows all 13 saved skills; the languages field refuses a license word, and an old hidden language entry with a comma stays as saved without blocking other changes');
  if(!/^\d{5,8}$/.test(sql("select pro_license from quotes where pro_id=(select id from pros where slug='max') order by created_at desc limit 1")))throw new Error('quote has no license number');
  await an.goto(B+'/rules');await an.waitForSelector('#messages');await an.waitForSelector('#limits');await an.goto(B+'/privacy');if(!/Phone and location/.test(await an.textContent('main'))||!/Resend \(email notifications\)/.test(await an.textContent('main')))throw new Error('privacy text not updated');
  await an.close();step('license line: CSLB number with a link or “No contractor license”; quotes keep the license number; rules for messages, problems and appeals; privacy covers phone and location');}
 {const an=await b.newPage();an.on('pageerror',e=>errs.push('anon '+e.message));
  await an.goto(B+'/');const hm=await an.textContent('main');if(!/Only the pros you pick see your request\. They do not pay us for your contact\./.test(hm)||!/Up to three companies and pros at once\. Only they get your request\./.test(hm)||/Only they will call you/.test(hm))throw new Error('home does not state the one rule');
  await an.goto(B+'/rules');if(!/ask up to three at once/.test(await an.textContent('main')))throw new Error('rules do not state the one rule');
  if(await an.locator('header .nav a[href="/questions"]').count())throw new Error('Questions is in the menu with fewer than 5 verified pros');
  await an.goto(B+'/questions');if((await an.title()).length<3)throw new Error('questions page does not open by address');
  await an.close();step('one rule in all texts: compare, ask up to three, you choose one; empty sections leave the menu but open by address');}
 {const gc=await b.newContext({viewport:{width:1200,height:900}});const g=await gc.newPage();g.on('pageerror',e=>errs.push('guest2 '+e.message));
  await g.goto(B+'/callback?pro=max');await g.fill('input[name=phone]','(650) 555-0188');await g.fill('textarea[name=problem]','Garbage disposal hums but does not spin.');
  if(await g.locator('form button:not([type=button]):visible').count())throw new Error('the form button is visible while the guest gate is open');
  await g.fill('input[data-guest=name]','Greg Guest');await g.fill('input[data-guest=email]','greg@test.dev');await g.check('input[data-guest=agree]');await g.click('.guest-go');
  await g.waitForSelector('.code-step input');await g.fill('.code-step input',await code('greg@test.dev'));await g.waitForURL(/\/messages\/.*sent=callback/);await g.waitForSelector('.next-steps li.now');
  if(!/555-0188/.test(sql("select body from messages where sender_id=(select id from profiles where full_name='Greg Guest') limit 1")))throw new Error('guest call-back not saved');
  await gc.close();const an=await b.newPage();await an.goto(B+'/ask?trade=plumbing');await an.waitForSelector('.guest-wait');await an.goto(B+'/services');const soon=an.locator('a.chip:has-text("soon")');if(!(await soon.count()))throw new Error('no city is marked soon');await soon.first().click();await an.waitForSelector('text=Coming soon to');await an.close();
  step('guest asks for a call back without leaving the form (email code); the ask form has the same gate; a city with no pros says “coming soon”');}
 {const gc=await b.newContext({viewport:{width:1200,height:900}});const g=await gc.newPage();g.on('pageerror',e=>errs.push('greg '+e.message));
  await g.goto(B+'/login');await g.fill('input[type=email]','greg@test.dev');await fetch(MAIL+'/api/v1/messages',{method:'DELETE'});await g.click('button:has-text("Send code")');
  await g.waitForSelector('input[autocomplete=one-time-code]');await g.fill('input[autocomplete=one-time-code]',await code('greg@test.dev'));await g.waitForURL(/account/);
  await g.goto(B+'/book?pro=max');await g.selectOption('select[name=svc]','faucet-replacement');await g.click('.day:not(:disabled) >> nth=0');await g.click('.daypick .tbtn label >> nth=0');await g.fill('input[name=address]','55 Oak St');await g.click('.addr-list li >> nth=0');await g.click('button:has-text("Send booking request")');await g.waitForURL(/orders\/[0-9a-f-]{36}/);
  const oid=g.url().match(/orders\/([0-9a-f-]{36})/)[1];const t0=sql("select starts_at from bookings where id='"+oid+"'");
  await g.click('summary:has-text("Move the visit")');await g.click('details .day:not(:disabled) >> nth=1');await g.click('details .daypick .tbtn label >> nth=0');await g.click('button:has-text("Send the new time")');await g.waitForSelector('text=New time sent to the pro');
  if(sql("select starts_at from bookings where id='"+oid+"'")===t0)throw new Error('visit was not moved');
  for(const st of ['confirmed','in_progress'])sql("update bookings set status='"+st+"' where id='"+oid+"'");
  await s.goto(B+'/orders/'+oid);await jobStep(s,'Job done','select[name=days]');await s.selectOption('select[name=days]','90');await s.click('form:has(select[name=days]) button');await s.waitForSelector('text=until');
  await g.goto(B+'/orders/'+oid);await g.waitForSelector('text=Warranty on the work from the pro');
  sql("update bookings set done_at=now()-interval '6 days' where id='"+oid+"'");await g.reload();await g.waitForSelector('text=Confirmed by itself');await g.goto(B+'/my-home');await g.waitForSelector('text=Warranty until');
  // one note about the finished job (the #rate link), and one receipt for the request itself
  {const greg="(select id from profiles where full_name='Greg Guest')";
   if(sql("select count(*) from notifications where user_id="+greg+" and link='/orders/"+oid+"#rate'")!=='1')throw new Error('more than one note about the finished job');
   if(sql("select count(*) from notifications where user_id="+greg+" and link='/orders/"+oid+"' and body like 'Request sent to Max Solo for %'")!=='1')throw new Error('no single receipt for the booking request');}
  await gc.close();step('order: the client moves a visit, the pro sets a 90-day warranty, a silent job is confirmed after 5 days, My home shows the warranty');}
 {const an=await b.newPage();an.on('pageerror',e=>errs.push('anon '+e.message));
  // a $90 faucet and a $120 drain cannot be compared: on the list of a whole trade "Lowest price" asks for the job first
  await an.goto(B+'/search?trade=plumbing');if((await an.locator('.sctl-sort .chip').count())!==4)throw new Error('four orders expected');await an.click('.sctl-sort a:has-text("Lowest price")');await an.waitForURL(/sort=price/);
  await an.waitForSelector('.sctl-why:has-text("To compare prices, pick a job first.")');if(!/never sold/.test(await an.textContent('.sctl-why')))throw new Error('no line about places not being sold');
  await an.click('.trade-row a.chip:has-text("Faucet replacement")');await an.waitForURL((u)=>u.searchParams.get('svc')==='faucet-replacement'&&u.searchParams.get('sort')==='price');await an.waitForSelector('.sctl-why:has-text("The lowest price set by a pro comes first")');
  {const names=await an.$$eval('.list > .pc-wrap, .list > .res-part',(els)=>els.map((e)=>e.className.includes('res-part')?'['+e.textContent.trim()+']':e.querySelector('.pc-link').textContent.trim()));
   if(names[0]!=='Max Solo'||names[1]!=='[No price set: ask]'||names.length<3)throw new Error('lowest price: those with a price first, the others under their own heading: '+names.join(' | '));}
  await an.goto(B+'/book?pro=max&svc=faucet-replacement');await an.waitForSelector('.svc-q');await an.click('.svc-q .chip:has-text("Kitchen")');await an.click('.svc-q .chip:has-text("Leaks under the sink")');
  if((await an.inputValue('input[name=qa]'))!=='Where is the faucet? Kitchen\nWhat is wrong? Leaks under the sink')throw new Error('quick answers are not in the request');
  await an.selectOption('select[name=svc]','__other');if(await an.locator('.svc-q').count())throw new Error('questions stay for a job that is not in the list');
  await an.close();step('search: four orders, places are not sold, "Lowest price" asks for a job on a trade\u2019s list and then puts the prices the pros set first; booking: quick questions for the service travel with the request');}
 {const cv=sql("select c.id from conversations c join profiles p on p.id=c.client_id where p.full_name='Greg Guest' and c.pro_id=(select id from pros where slug='max') limit 1");
  await s.goto(B+'/messages/'+cv);await s.click('.chat-safety summary');await s.click('.chat-safety button:has-text("Block")');await s.click('.chat-safety .confirmstep button:has-text("Yes, block")');await s.waitForSelector('.blocked-note >> visible=true');
  if(sql("select count(*) from user_blocks where user_id=(select id from pros where slug='max')")!=='1')throw new Error('block not saved');
  await s.evaluate(()=>{document.querySelector('.chat-safety').open=true});await s.selectOption('.chat-safety select[name=kind]','spam');await s.fill('.chat-safety textarea[name=details]','Keeps sending ads');await s.click('.chat-safety button:has-text("Submit report")');await s.waitForSelector('text=Report sent');
  if(sql("select kind||'|'||status from user_reports")!=='spam|open')throw new Error('report not saved');
  await s.evaluate(()=>{document.querySelector('.chat-safety').open=true});await s.click('.blocked-note button:has-text("Unblock")');await s.waitForFunction(()=>![...document.querySelectorAll('.blocked-note')].some((e)=>e.offsetParent));if(sql("select count(*) from user_blocks where user_id=(select id from pros where slug='max')")!=='0')throw new Error('unblock not saved');
  step('chat: a pro blocks and unblocks a client and sends a report to the admin');}
 {const post=(secret,body)=>fetch(B+'/api/notify',{method:'POST',headers:{'Content-Type':'application/json','x-notify-secret':secret},body:JSON.stringify(body)});
  if((await post('wrong',{to:'a@test.dev',body:'New booking request.'})).status!==403)throw new Error('notify accepts a wrong secret');
  const r=await (await post('e2e-secret',{to:'gina@test.dev',name:'Gina Guest',lang:'ru',body:'New quote from Max Solo: $370.00.',link:'/messages/abc'})).json();
  if(!r.fake||!/Max Solo/.test(r.mail.subject)||!/[а-я]/.test(r.mail.subject)||!r.mail.text.includes('/messages/abc')||!/Gina/.test(r.mail.text))throw new Error('email is not composed in the reader language: '+JSON.stringify(r).slice(0,200));
  // the same email sent again (alone, or as a one-line summary) gets the same key for the mail service; another note or an email without note numbers does not
  const one={to:'gina@test.dev',name:'Gina Guest',lang:'en',body:'Your visit was cancelled.',link:'/orders/abc'};
  const ky=async(x)=>(await (await post('e2e-secret',x)).json()).key;
  const k1=await ky({...one,ids:[7]}),k2=await ky({...one,items:[{body:one.body,link:one.link}],more:0,ids:[7]}),k3=await ky({...one,ids:[8]}),k0=await ky(one);
  if(!/^nf-[0-9a-f]{48}$/.test(k1||'')||k1!==k2||k1===k3||k0!==null)throw new Error('email key for the mail service: '+JSON.stringify([k1,k2,k3,k0]));
  if(sql("select count(*) from notifications where body='New report from a chat.'")==='0')throw new Error('admin got no note about the chat report');
  await s.goto(B+'/account');await s.click('form:has-text("Email notifications") button');await s.waitForSelector('form:has-text("Email notifications") button:has-text("Turn on")');
  if(sql("select email_notify from profiles where full_name='Max Solo'")!=='f')throw new Error('email switch not saved');await s.click('form:has-text("Email notifications") button');await s.waitForSelector('form:has-text("Email notifications") button:has-text("Turn off")');
  step('email: only the shared secret is accepted, the letter is in the reader language with a link, the same email sent again has the same key; the admin is told about a chat report; a person switches emails off and on');}
 {await s.goto(B+'/account/work');await s.fill('textarea[name=auto_reply]','Привет, отвечу позже');await s.click('form:has(textarea[name=auto_reply]) button');await s.waitForSelector('form:has(textarea[name=auto_reply]) .err');
  await s.fill('textarea[name=auto_reply]','Thanks! I am on a job and will answer after 6pm.');await s.fill('input[name=min_job]','150');await s.click('form:has(textarea[name=auto_reply]) button');await s.waitForSelector('form:has(textarea[name=auto_reply]) .okmsg');
  const an=await b.newPage();await an.goto(B+'/pro/max');await an.waitForSelector('text=Takes jobs from $150');await an.close();
  const gc=await b.newContext({viewport:{width:1200,height:900}});const g=await gc.newPage();await g.goto(B+'/callback?pro=max&msg=1');await g.fill('textarea[name=problem]','Do you fix outdoor spigots?');
  await g.fill('input[data-guest=name]','Hana Guest');await g.fill('input[data-guest=email]','hana@test.dev');await g.check('input[data-guest=agree]');await g.click('.guest-go');await g.waitForSelector('.code-step input');await g.fill('.code-step input',await code('hana@test.dev'));
  await g.waitForURL(/\/messages\//);await g.reload();await g.waitForSelector('text=Auto-reply');if(!/after 6pm/.test(await g.textContent('main')))throw new Error('auto-reply text is not in the chat');
  if(sql("select count(*) from messages where auto")!=='1')throw new Error('auto-reply count');await gc.close();
  sql("update pros set auto_reply=null, min_job=null where slug='max'");
  step('pro terms: auto-reply in English only, sent once and marked in the chat; the smallest job is shown on the pro page');}
 {const fk=await user(b,'fake@test.local','Fred Fake');await fk.goto(B+'/join/pro');await fk.fill('input[name=name]','Fred Fake');await pickTrade(fk);await fk.fill('input[name=license]','8246895');
  await fk.click('summary:has-text("Water Heaters")');await fk.waitForSelector('.lic-review input[name=license_review]:checked',{timeout:15000});await fk.check('input[name=svc_tank-water-heater-replacement]');await fk.check('input[name=svc_faucet-replacement]');await fk.check('input[name=agree]');
  if(!(await fk.locator('.sv-row.wait:has(input[name=svc_tank-water-heater-replacement])').count()))throw new Error('permit job not marked waiting');
  await fk.waitForSelector('.submit-wrap:not(.blocked)');await fk.click('button:has-text("Create my profile")');await fk.waitForURL(/account/);
  if(sql("select status from pros where display_name='Fred Fake'")!=='pending')throw new Error('typed license made the profile public');
  if(sql("select active::text||'/'||needs_approval::text from pro_services s join pros p on p.id=s.pro_id where p.display_name='Fred Fake' and s.service_id='tank-water-heater-replacement'")!=='false/true')throw new Error('permit job should wait for the license approval');
  const ad=await user(b,'admin@test.local');await ad.goto(B+'/admin');const fm=ad.locator('form:has-text("Fred Fake")');if(await fm.locator('input[name=id_ok]').count())throw new Error('an ID tick for a pro without a photo');await fm.locator('input[name=license_ok]').uncheck();await fm.locator('button:has-text("Approve")').first().click();
  for(let i=0;i<20&&sql("select status from pros where display_name='Fred Fake'")!=='verified';i++)await ad.waitForTimeout(300);
  if(sql("select coalesce(license_no,'none')||'/'||license_status from pros where display_name='Fred Fake'")!=='none/none')throw new Error('unconfirmed license kept');
  if(sql("select count(*) from pro_services s join pros p on p.id=s.pro_id where p.display_name='Fred Fake' and s.active and s.service_id='tank-water-heater-replacement'")!=='0')throw new Error('license job still active');
  if(sql("select count(*) from pro_services s join pros p on p.id=s.pro_id where p.display_name='Fred Fake' and s.active and s.service_id='faucet-replacement'")!=='1')throw new Error('small job removed');
  await ad.goto(B+'/admin');await ad.setInputFiles('input[type=file][accept*=csv]',__dirname+'/cslb-sample.csv');await ad.waitForSelector('.okmsg:has-text("Done")',{timeout:60000});
  if(sql("select count(*) from cslb_licenses")!=='4'||sql("select classes::text from cslb_licenses where license_no='1121547'")!=='{C36,C10}')throw new Error('CSLB list not uploaded right');
  if(sql("select license_auto->>'result' from pros where display_name='Max Solo'")!=='ok')throw new Error('pros not checked again after the upload');
  await fk.goto(B+'/account/profile');await fk.waitForSelector('.lic-box');await fk.fill('.lic-box input[name=license]','12ab');await fk.click('.lic-box button');await fk.waitForSelector('.lic-box .err');
  await fk.fill('.lic-box input[name=license]','1121547');await fk.click('.lic-box button');await fk.waitForSelector('.lic-box .err:has-text("SOLO MAX")');
  if(sql("select coalesce(license_no,'none') from pros where display_name='Fred Fake'")!=='none')throw new Error('someone else\'s license was accepted');
  // Codex review 17: the box for the admin check appears only after the number is checked; unticked, it stays unticked
  // after a reload (the draft puts it back when it appears)
  {const rv=await user(b,'rita@test.local','Rita Review');await rv.goto(B+'/join/pro');await rv.fill('input[name=name]','Rita Review');await pickTrade(rv);await rv.fill('input[name=license]','8246895');
   await rv.waitForSelector('.lic-review input[name=license_review]:checked',{timeout:15000});await rv.uncheck('.lic-review input[name=license_review]');await rv.waitForTimeout(400);
   await rv.reload();await rv.waitForSelector('.lic-review input[name=license_review]',{timeout:15000});await rv.waitForTimeout(600);
   if(await rv.isChecked('.lic-review input[name=license_review]'))throw new Error('the box for the admin check came back ticked after a reload');
   if(!/"license_review":false/.test(await rv.evaluate(()=>localStorage.getItem('nf_draft_pro-new')??'')))throw new Error('the draft lost the unticked box');
   // Codex review 18: a new number hides the box while it is checked; text typed meanwhile must not drop the unticked box
   await rv.fill('input[name=license]','8246896');await rv.fill('textarea[name=bio]','Small plumbing repairs.');
   await rv.waitForSelector('.lic-review input[name=license_review]',{timeout:15000});await rv.waitForTimeout(400);
   if(await rv.isChecked('.lic-review input[name=license_review]'))throw new Error('the box came back ticked after the number changed');
   await rv.reload();await rv.waitForSelector('.lic-review input[name=license_review]',{timeout:15000});await rv.waitForTimeout(600);
   if(await rv.isChecked('.lic-review input[name=license_review]'))throw new Error('the unticked box came back ticked: it was hidden while a new number was checked and text was typed meanwhile');
   await rv.evaluate(()=>{for(const k of ['','_custom','_photo','_map','_work','_trade'])localStorage.removeItem('nf_draft_pro-new'+k);});await rv.close();}
  step('the box for the admin check, unticked, stays unticked after a reload, also after it was hidden while a new number was checked');
  {const nn=await user(b,'nm@test.local','Nina Other');await nn.goto(B+'/join/pro');await nn.fill('input[name=name]','Nina Other');await pickTrade(nn);await nn.fill('input[name=license]','1121547');
   await nn.waitForSelector('.name-bad');if(await nn.locator('.lic-review').count())throw new Error('manual check offered for someone else\'s license');}
  await fk.fill('.lic-box input[name=license]','1076543');await fk.click('.lic-box button');await fk.waitForSelector('.lic-box.pending');
  if(sql("select license_no||'/'||license_status from pros where display_name='Fred Fake'")!=='1076543/pending')throw new Error('corrected license not pending');
  if(sql("select license_auto->>'result' from pros where display_name='Fred Fake'")!=='ok')throw new Error('corrected license not found in the CSLB list');await fk.waitForSelector('.lic-box .cslb-mark.ok');
  await ad.goto(B+'/admin');await ad.waitForSelector('.lic-q:has-text("Fred Fake") .cslb-mark.ok');
  await ad.goto(B+'/admin');await ad.click('.lic-q:has-text("Fred Fake") button:has-text("Confirm")');
  for(let i=0;i<20&&sql("select license_status from pros where display_name='Fred Fake'")!=='verified';i++)await ad.waitForTimeout(300);
  if(sql("select license_status from pros where display_name='Fred Fake'")!=='verified')throw new Error('admin confirm failed');
  step('a made-up license number does not count: not confirmed automatically → offered to the admin for a manual check, the permit job is saved as waiting; the profile waits for the check; the admin does not confirm it → number removed, permit job switched off, small jobs stay; the pro sends a corrected number from the account (bad format refused) → admin uploads the CSLB list (CSV) → the number is found automatically (green mark for the pro and the admin) → admin confirms it; a license in someone else\'s name is refused in the account and flagged in the sign-up form');
 // Codex review 18: a price the database cannot keep ($1,000,000 or more) is refused before anything is saved, so the
 // own services saved before stay (before, they were deleted and the save still said it went through)
 {const fid="(select id from pros where display_name='Fred Fake')";
  try{
   await fk.goto(B+'/account/profile');await fk.waitForTimeout(900);
   await fk.click('button:has-text("Add your own service")');await fk.locator('input[name=custom_name]').last().fill('Water heater flush');await fk.locator('input[name=custom_price]').last().fill('200');
   await fk.click('button:has-text("Save changes")');await fk.waitForSelector('.okmsg',{timeout:15000});
   if(sql(`select string_agg(name||' '||price::int, ', ') from pro_custom_services where pro_id=${fid}`)!=='Water heater flush 200')throw new Error('own service not saved for the licensed pro');
   await fk.click('button:has-text("Add your own service")');await fk.locator('input[name=custom_name]').last().fill('Whole house repipe');await fk.locator('input[name=custom_price]').last().fill('1000000');
   if((await fk.getAttribute('input[name=custom_price] >> nth=-1','max'))!=='999999')throw new Error('the price field does not stop at what the database keeps');
   await fk.evaluate(()=>{document.querySelector('form.list').noValidate=true;}); // as a request from an old browser or the API
   await fk.click('button:has-text("Save changes")');await fk.waitForSelector('div.err[role=alert]:has-text("under $1,000,000")',{timeout:15000});
   if(sql(`select string_agg(name||' '||price::int, ', ') from pro_custom_services where pro_id=${fid}`)!=='Water heater flush 200')throw new Error('a refused price changed the saved own services');
  }finally{sql(`delete from pro_custom_services where pro_id=${fid}`);await fk.evaluate(()=>{for(const k of ['','_custom','_photo','_map','_work','_trade'])localStorage.removeItem('nf_draft_pro-edit'+k);}).catch(()=>{});}
 }
 step('a price of $1,000,000 or more is refused before saving: the own services saved before stay');
 }
 step('search: Russian phrase → "what needs doing?" with the right job; Spanish phrase → straight to the job');
 await c.goto(B+'/book?pro=max&estimate=1&svc=faucet-replacement');await c.selectOption('select[name=city]','Redwood City');await c.fill('textarea[name=notes]','Kitchen faucet drips under the handle.');
 await c.setInputFiles('.drop input >> nth=0',IMG('w1'));await c.waitForSelector('input[name=photo_url]',{state:'attached'});
 const sum=await c.textContent('.summary');if(!sum.includes('Max Solo')||!sum.includes('Redwood City')||!/\$400\s*pro\u2019s own price/.test(sum))throw new Error('summary wrong: '+sum);
 await c.click('button:has-text("Send to Max")');await c.waitForURL(/messages\/[0-9a-f-]{36}\?sent=estimate/);await c.waitForSelector('.next-steps li.now');await c.waitForSelector('text=Kitchen faucet drips');await c.waitForSelector('img[alt=Photo]');
 step('estimate: one pro, city only, photo attached, summary showed who gets it → lands in chat with the pro');
 await c.goto(B+'/feed');await c.click('.post a:has-text("I have the same") >> nth=0');await c.waitForURL(/ref=post/);await c.waitForSelector('.refwork');
 await c.selectOption('select[name=city]','San Carlos');await c.fill('textarea[name=notes]','Same problem in my kitchen.');await c.click('button:has-text("Send to Max")');await c.waitForURL(/sent=estimate/);
 if(sql("select count(*) from work_requests where post_id is not null")!=='1')throw new Error('work request not stored');
 await s.goto(B+'/friends?v=mine');await s.waitForSelector('text=1 request from this work');
 step('"I have the same" under Max\'s post → request with the example attached; Max sees 1 request from this work');
 const tomSlug=sql("select slug from pros where display_name='Tom Tech'");sql("update pros set is_demo=true where display_name='Tom Tech'");
 await c.goto(B+'/pro/'+tomSlug);await c.waitForSelector('text=Demo profile');await c.click('.stick3 a:has-text("Request a time")');await c.waitForURL(/\/book\?pro=/);if(!(await c.locator('button.btn:has-text("Send booking request")').isDisabled()))throw new Error('demo profile bookable');sql("update pros set is_demo=false where display_name='Tom Tech'");
 await c.goto(B+'/my-home');await c.waitForSelector('.homejob >> text=Grohe');await c.waitForSelector('.homejob a:has-text("Book again")');
 if(!(await c.locator('.more summary').isVisible())||(await c.locator('.bar .nav').isVisible()))throw new Error('phone header not compact');
 await c.screenshot({path:D+'e_home.png',fullPage:true});
 step('demo profile cannot be booked; My home lists the finished job with the installed Grohe part; phone header is one row with ⋯');
 // full-height photo: background removed in the browser, glow colour from clothes
 if(!process.env.ROOM_IMG)console.log('  SKIPPED full-height photo: set ROOM_IMG to a photo of a standing person');else{
 if(process.env.MP_MODEL)await s.route(/storage\.googleapis\.com/,r=>r.fulfill({path:process.env.MP_MODEL,contentType:'application/octet-stream'}));
 await s.goto(B+'/account/profile');await s.setInputFiles('.figfield input[type=file]',process.env.ROOM_IMG);await s.waitForSelector('.figfield .fig-sil.cut img',{timeout:120000});
 await s.waitForFunction(()=>(document.querySelector('input[name=figure_url]')?.value||'').includes('/figure-'),null,{timeout:60000});
 const before=await s.inputValue('input[name=figure_url]');await s.click('.figfield .flipbtn >> nth=1');await s.waitForFunction((b)=>{const v=document.querySelector('input[name=figure_url]')?.value;return v&&v!==b},before,{timeout:60000});
 {const b2=await s.inputValue('input[name=figure_url]');await s.click('.figfield .cropbtn');await s.waitForSelector('.crop-r');await s.locator('.crop-img').evaluate(e=>e.scrollIntoView({block:'center'}));await s.waitForTimeout(300);const h=await s.locator('.crop-h.e').boundingBox();await s.mouse.move(h.x+h.width/2,h.y+h.height/2);await s.mouse.down();await s.mouse.move(h.x-40,h.y+h.height/2,{steps:5});await s.mouse.up();
 await s.click('.crop button:has-text("Crop")');await s.waitForFunction((b)=>{const v=document.querySelector('input[name=figure_url]')?.value;return v&&v!==b},b2,{timeout:60000});if(!(await s.locator('.figfield .fshadow').count()))throw new Error('no floor shadow under the figure');}
 await s.goto(B+'/lang?to=ru&back=%2Faccount%2Fprofile');await s.waitForFunction(()=>(document.querySelector('input[name=figure_url]')?.value||'').includes('/figure-'),null,{timeout:20000});await s.goto(B+'/lang?to=en&back=%2Faccount%2Fprofile');await s.waitForFunction(()=>(document.querySelector('input[name=figure_url]')?.value||'').includes('/figure-'),null,{timeout:20000});
 await s.click('button:has-text("Preview my page")');await s.waitForSelector('.pv .pname:has-text("Max Solo")');await s.waitForSelector('.pv .fig-sil.cut img');await s.click('.pv button:has-text("Back to editing")');
 await s.click('button:has-text("Save changes")');await s.waitForTimeout(1500);
 const fa=sql("select coalesce(figure_url,'')||' '||accent from pros where display_name='Max Solo'");if(!fa.includes('/figure-')||!sql("select photo_url from pros where display_name='Max Solo'").includes('/avatar-')||!/#[0-9A-F]{6}$/.test(fa))throw new Error('figure not saved: '+fa);
 await s.goto(B+'/max');await s.waitForSelector('.figcol .fig-sil.cut img');
 step('pro added a full-height photo in the profile form → background removed in the browser, mirrored, cropped with the frame (shadow under the shoes), kept after a language switch, previewed, saved; glow colour '+fa.slice(-7)+' from clothes, shown on the page');}
 // urgent calls
 await s.goto(B+'/account');if(!/go offline/i.test(await s.textContent('main'))){await s.click('button:has-text("Go online")');await s.check('input[name=go_mode] >> nth=1');await s.click('.go-online button.btn:has-text("Go online")');await s.waitForSelector('button:has-text("Go offline") >> visible=true')}
 await s.click('details.urgent-fold > summary');await s.fill('input[name=fee]','75');await s.click('button:has-text("I take urgent calls")');await s.waitForSelector('text=Urgent call-out: +$75');
 sql("update pros set online_until=now()+interval '2 hours' where display_name='Tom Tech'");
 // the home page counts nobody: one small link leads to those who take urgent calls right now, and the numbers are there
 await c.goto(B+'/');if(await c.locator('.urg-stats, main .urgent').count())throw new Error('the home page still counts the pros');
 await c.click('a.hero-urgent[href="/urgent"]');await c.waitForURL(/\/online\?urgent=1/);const ou=await c.textContent('main');if(!ou.includes('Max Solo')||ou.includes('Tom Tech'))throw new Error('urgent list wrong');
 if(!/Urgent help: 1 pro(?!s)/.test(ou)||!/All online \(1\)/.test(ou)||!/Urgent calls \(1\)/.test(ou))throw new Error('the numbers on the page of urgent calls are wrong: '+ou.slice(0,400));
 // Anna hid Tom before: he stands in none of her lists and numbers; a visitor sees both pros
 {const vg=await b.newContext({viewport:{width:1200,height:900}});const v0=await vg.newPage();await v0.goto(B+'/online?urgent=1');const vt=await v0.textContent('main');if(!/All online \(2\)/.test(vt)||!/Urgent calls \(1\)/.test(vt))throw new Error('a visitor does not see both pros online: '+vt.slice(0,400));await vg.close();}
 await c.screenshot({path:D+'e_urgent.png',fullPage:true});
 await c.goto(B+'/max');await c.waitForSelector('text=+$75 call-out');
 step('Max takes urgent calls (+$75) → "Urgent" on the home page opens the list of urgent calls with only Max on it, badge on his page');
 sql("update pros set online_until=null");
 // the home page advertises nobody; the client who had a job done sees her own past pros by name, in one line
 {const gp=await b.newPage();await gp.goto(B+'/');await cleanHome(gp,'the home page of a guest');if(await gp.locator('.hmine').count())throw new Error('a guest sees somebody\u2019s past pros');await gp.close();}
 await c.goto(B+'/');await cleanHome(c,'the home page of a client');{const ag=await c.textContent('p.hmine');if(!/Book again:/.test(ag)||!/Max/.test(ag)||await c.locator('p.hmine img').count())throw new Error('the client\u2019s own past pro is not in "Book again": '+ag);}
 await c.click('p.hmine a:has-text("Max")');await c.waitForURL(/\/book\?pro=max/);
 step('home page: no pro, no company, no face or work photo, no price and no word about licenses, for a guest and for a client; "Book again" names the pros of her own finished jobs and opens the request');
 // pro tools: quiet hours, blocked list, ready replies, price in quote, client notes, numbers
 
 await s.goto(B+'/account/contact');await s.waitForSelector('h1:has-text("Who can contact me")');
 await s.selectOption('select[name=from]','22');await s.selectOption('select[name=to]','6');await s.click('form:has(select[name=from]) button:has-text("Save")');await s.waitForSelector('text=10:00 PM – 6:00 AM');
 if(sql("select quiet_from||'-'||quiet_to from profiles where id='"+maxId+"'")!=='22-6')throw new Error('quiet hours not saved');
 const cl=sql("select client_id from conversations where pro_id='"+maxId+"' and peer_id is null and client_id not in (select id from pros) limit 1");
 sql("insert into user_blocks(user_id,blocked_id) values ('"+maxId+"','"+cl+"') on conflict do nothing");
 await s.goto(B+'/account/contact');await s.click('button:has-text("Unblock")');await s.waitForSelector('text=Nobody is blocked');
 if(sql("select count(*) from user_blocks where user_id='"+maxId+"'")!=='0')throw new Error('unblock failed');
 await s.goto(B+'/account/work#replies');await s.fill('form:has(button:has-text("Add")) input[name=body]','I can come tomorrow between 8 and 10 am.');await s.click('form:has(input[name=body]) button:has-text("Add")');await s.waitForSelector('text=(1/10)');
 const cv=sql("select id from conversations where pro_id='"+maxId+"' and client_id='"+cl+"' and peer_id is null limit 1");
 await s.goto(B+'/messages/'+cv);await s.waitForSelector('.snips .chip');await s.click('.snips .chip');
 if(!(await s.inputValue('textarea[name=body]')).includes('between 8 and 10'))throw new Error('ready reply not inserted');
 const qo=await s.$$eval('select[name=service] option',o=>o.map(x=>x.textContent).join('|')).catch(()=>'');if(qo&&!qo.includes(' · $'))throw new Error('quote form has no prices from my list: '+qo.slice(0,120));
 await s.goto(B+'/account/clients');await s.waitForSelector('h1:has-text("My clients")');
 const nc=Number(sql("select count(distinct client_id) from bookings where pro_id='"+maxId+"' and status in ('confirmed','on_the_way','in_progress','done')"));
 if(nc>0){await s.fill('input[name=note] >> nth=0','Gate code 1234, small dog');await s.click('form:has(input[name=note]) button:has-text("Save") >> nth=0');await s.waitForTimeout(1200);if(sql("select count(*) from pro_client_notes where pro_id='"+maxId+"' and note like 'Gate code%'")!=='1')throw new Error('client note not saved')}
 sql("delete from pro_views where pro_id='"+maxId+"'");await c.evaluate(()=>sessionStorage.clear());await s.evaluate(()=>sessionStorage.clear());await c.goto(B+'/max');await c.waitForTimeout(2500);await c.reload();await c.waitForTimeout(1500);await s.goto(B+'/max');await s.waitForTimeout(2000);
 const pv=sql("select count(*) from pro_views where pro_id='"+maxId+"'");if(pv!=='1')throw new Error('page views wrong (own visit must not count): '+pv);
 await s.goto(B+'/account');const ds=await s.textContent('.desk-stats');if(!/1\s*page views?/.test(ds))throw new Error('desk numbers wrong: '+ds);
 await s.screenshot({path:D+'e_desk_stats.png',fullPage:true});
 step('pro tools: quiet hours saved, unblock from one list, ready reply one tap in chat, prices in the quote form, private client note ('+nc+' clients), page views counted without own visits');
 // stage 3: pro passport, past-client reviews on a separate shelf, home reminders, one review update after a fix
 await c.goto(B+'/pro/max/passport');await c.waitForSelector('h2:has-text("Pro passport")');
 const ppj=Number(sql("select count(*) from bookings where pro_id='"+maxId+"' and status='done'"));
 // the number of finished jobs stays hidden until 100 (JOBS_COUNTER_MIN); reviews and returning clients still show
 if(ppj>0){const pg=await c.textContent('.pp-grid');if(ppj<100&&/finished job/i.test(pg))throw new Error('passport shows a job count under 100: '+pg);if(!/review/i.test(pg))throw new Error('passport lost the review count: '+pg)}
 // public profile: no job counter under 100, the owner-only invite to add review-site links is not shown to visitors
 await c.goto(B+'/pro/max');if(await c.locator('.pf-counter').count())throw new Error('job counter shown under 100 jobs');if(await c.locator('.pf-add').count())throw new Error('owner hint shown to a visitor');if(!(await c.locator('.pf-about').count()))throw new Error('About card missing');
 await c.goto(B+'/pro/max/passport');await c.waitForSelector('h2:has-text("Pro passport")');
 const ratBefore=sql("select count(*)||'/'||coalesce(sum(punctuality+workmanship+cleanliness+communication+pricing),0) from reviews where pro_id='"+maxId+"'");
 const pz=await user(b,'past@test.local','Olga Petrova');
 await pz.goto(B+'/pro/max/confirm');await pz.waitForSelector('h1:has-text("work for you")');
 await pz.fill('input[name=job]','Replaced the water heater');await pz.selectOption('select[name=stars]','5');await pz.fill('textarea[name=body]','On time and clean work.');
 await pz.check('input[name=truth]');await pz.click('button:has-text("Confirm and post")');await pz.waitForSelector('text=Your review is saved');
 if(sql("select author_name||'|'||rating from outside_reviews where pro_id='"+maxId+"'")!=='Olga P.|5')throw new Error('outside review not saved');
 if(sql("select count(*)||'/'||coalesce(sum(punctuality+workmanship+cleanliness+communication+pricing),0) from reviews where pro_id='"+maxId+"'")!==ratBefore)throw new Error('outside review changed the rating');
 await pz.goto(B+'/max');await pz.waitForSelector('#outside:has-text("Replaced the water heater")');
 await pz.goto(B+'/my-home');await pz.waitForSelector('text=Jobs before NovaFides');
 await pz.fill('input[name=title]','Flush the water heater');await pz.selectOption('select[name=months]','6');await pz.click('button:has-text("Remind me")');await pz.waitForSelector('#reminders ~ .list b:has-text("Flush the water heater")');
 sql("update home_reminders set due=current_date-1 where title='Flush the water heater'");
 if(sql("select public.send_due_reminders()")!=='1')throw new Error('due reminder not sent');
 await pz.goto(B+'/my-home');await pz.waitForSelector('.rem-due');await pz.click('.rem-due button:has-text("Done")');await pz.waitForFunction(()=>!document.querySelector('.rem-due'));
 await pz.screenshot({path:D+'e_my_home.png',fullPage:true});await pz.context().close();
 await s.goto(B+'/account/reviews');await s.waitForSelector('text=novafides.pro/pro/max/confirm');await s.waitForSelector('text=Confirmed so far');
 await s.goto(B+'/pro/max/confirm');await s.waitForSelector('text=This is your own link');
 const rvb=sql("select r.booking_id from reviews r where r.pro_id='"+maxId+"' and not r.updated_once limit 1");
 if(rvb){const rcl=sql("select client_id from reviews where booking_id='"+rvb+"'");
  sql("insert into problems(booking_id,reporter_id,kind,body,status,resolution,resolved_at) values ('"+rvb+"','"+rcl+"','quality','A small leak after the job.','resolved','The pro came back and fixed it.',now())");
  const own=sql("select email from auth.users where id='"+rcl+"'");
  {const op=await user(b,own,'');
   await op.goto(B+'/orders/'+rvb);await op.click('summary:has-text("Update your review")');await op.click('details[open] summary:has-text("Rate each skill")');await op.selectOption('select[name=workmanship]','5');await op.click('button:has-text("Update review")');await op.waitForSelector('text=You updated your review after the problem was solved');
   if(sql("select resolved::text||updated_once::text from reviews where booking_id='"+rvb+"'")!=='truetrue')throw new Error('review not updated after fix');
   await op.reload();if(await op.$('summary:has-text("Update your review")'))throw new Error('review can be updated twice');await op.context().close()}}
 step('stage 3: passport page from finished jobs ('+ppj+'), past client confirmed a job → separate shelf, rating untouched ('+ratBefore+'), shown in her My home; reminder added, became due, notified once, done; review updated once after a solved problem'+(rvb?'':' (no review to update in this run)'));
 // inbox shelves for a pro
 await s.goto(B+'/messages');await s.waitForSelector('.shelves');const shAll=Number(await s.textContent('.shelves a[href="/messages"] b'));
 const shSum=(await s.$$eval('.shelves a[href*="shelf="] b',e=>e.map(x=>Number(x.textContent)))).reduce((a,x)=>a+x,0);if(shAll<1||shSum!==shAll)throw new Error('shelves do not add up: '+shSum+' of '+shAll);
 const shK=await s.$$eval('.shelves a[href*="shelf="]',e=>e.map(x=>x.getAttribute('href').split('=')[1]));
 await s.click('.shelves a[href*="shelf='+shK[0]+'"]');await s.waitForURL(/shelf=/);const shN=Number(await s.textContent('.shelves a[aria-current="true"] b'));if((await s.$$('.list > a.card')).length!==shN)throw new Error('shelf list does not match its counter');
 step('pro inbox by shelves ('+shK.join(', ')+'): every chat sits on exactly one shelf, '+shAll+' in total, the list matches the counter');
 // ideas for the site in the Lounge
 await s.goto(B+'/lounge?kind=idea&new=1');await s.waitForSelector('text=Tell us what to add or fix');if(!(await s.isChecked('input[name=kind][value=idea]')))throw new Error('idea kind is not preselected');
 await s.fill('textarea[name=body]','Let me copy last week in the calendar with one tap.');await s.click('button:has-text("Post")');await s.waitForSelector('.lpost >> text=copy last week');
 await t.goto(B+'/lounge?kind=idea');await t.click('.lpost:has-text("copy last week") button.vote');await t.waitForSelector('.lpost:has-text("copy last week") button.vote[aria-pressed="true"]');
 if(sql("select count(*) from lounge_votes")!=='1')throw new Error('vote not saved');
 await a.goto(B+'/admin');await a.waitForSelector('text=Ideas for the site from pros');await a.goto(B+'/lounge?kind=idea');await a.click('.lpost:has-text("copy last week") a.ago');await a.waitForURL(/lounge\/[0-9a-f-]{36}/);await a.click('.lpost:has-text("copy last week") button:has-text("Planned")');await a.waitForSelector('.idea-st.planned');
 if(sql("select idea_status from lounge_posts where kind='idea'")!=='planned')throw new Error('idea status not saved');
 if(sql("select count(*) from notifications where body='Your idea for the site is planned.'")!=='1'||sql("select count(*) from notifications where body like 'New idea for the site from %'")!=='1')throw new Error('idea notifications missing');
 await c.goto(B+'/lounge?kind=idea');if((await c.textContent('main')).includes('copy last week'))throw new Error('client saw an idea');
 step('ideas for the site: Max suggests, Tom votes "I want this too", the owner is told, marks it Planned and Max is told; clients do not see it');
 // pass the job to a colleague with the client's consent
 const hConv=sql("select c.id from conversations c join auth.users u on u.id=c.client_id where u.email='client@test.local' and c.pro_id='"+maxId+"' and c.peer_id is null and c.company_id is null limit 1");
 const tomId2=sql("select id from pros where display_name='Tom Tech'");sql("insert into pro_contacts (pro_id,colleague_id) values ('"+maxId+"','"+tomId2+"') on conflict do nothing");sql("delete from user_blocks");
 await s.goto(B+'/messages/'+hConv);await s.click('.handoff-box summary');await s.selectOption('.handoff-box select[name=colleague]',tomId2);await s.fill('.handoff-box textarea[name=note]','Water heater swap, I am booked this week.');await s.click('.handoff-box button:has-text("Ask the client")');
 await s.waitForSelector('text=Waiting for the client to answer');
 await t.goto(B+'/messages');if((await t.textContent('main')).includes('Water heater swap, I am booked'))throw new Error('colleague saw the job before the client agreed');
 await c.goto(B+'/messages/'+hConv);await c.waitForSelector('.card.handoff >> text=Tom Tech');await c.click('.card.handoff button:has-text("Yes, open a chat")');await c.waitForURL(u=>/messages\/[0-9a-f-]{36}/.test(u.pathname)&&!u.pathname.includes(hConv));
 await c.waitForSelector('text=Passed on by Max Solo: Water heater swap');
 if(sql("select status from handoffs")!=='agreed')throw new Error('handoff not agreed');
 if(sql("select count(*) from notifications where body like '%passed you a job.%' and user_id='"+tomId2+"'")!=='1')throw new Error('colleague not told');
 await s.goto(B+'/messages/'+hConv);await s.waitForSelector('text=The client agreed: the job went to Tom Tech.');
 await t.goto(c.url());await t.waitForSelector('text=Passed on by Max Solo');
 step('pass the job: Max suggests Tom, Tom sees nothing until Anna agrees; then a chat with Tom opens with the note, and both pros are told');
 // pro network: "Pros I need" from a pro's own page, help on a job from a client chat, a pro sent to a neighbor
 {sql("delete from pro_helpers");const tomSlug=sql("select slug from pros where id='"+tomId2+"'");
  const anId=sql("select id from auth.users where email='client@test.local'"),giId=sql("select id from auth.users where email='gina@test.dev'");
  await s.goto(B+'/pro/'+tomSlug);await s.click('button:has-text("Add to Pros I need")');await s.waitForSelector('a.btn:has-text("In my Pros I need")');
  if(sql("select count(*) from pro_helpers where helper_id='"+tomId2+"'")!=='1')throw new Error('Pros I need not saved from the pro page');
  // help on a job (0097): the client's chat leads to the invite; picking the visit there brings its day and its time (1 PM, not
  // the form's usual start), the pay and the task go along; the helper sees the street only after the yes
  // (a day of the next 7, the ones the calendar shows, on which Max has nothing yet)
  const hIn=sql("select d from generate_series(3,7) d where not exists (select 1 from bookings b where b.pro_id='"+maxId+"' and b.status in ('requested','confirmed','on_the_way','in_progress') and (b.starts_at at time zone 'America/Los_Angeles')::date=(now() at time zone 'America/Los_Angeles')::date+d) order by d limit 1");
  if(!hIn)throw new Error('Max has a visit on every day of the week: no free day for the invite step');
  const hDay=sql("select ((now() at time zone 'America/Los_Angeles')::date+"+hIn+")::text");
  const hVis=sql("insert into bookings (client_id, pro_id, service_id, status, chosen_by, starts_at, address) values ('"+anId+"','"+maxId+"','faucet-replacement','confirmed','client',('"+hDay+" 13:00'::timestamp at time zone 'America/Los_Angeles'),'12 Oak St, San Carlos, CA 94070') returning id").split('\n')[0];
  await s.goto(B+'/messages/'+hConv);await s.click('#help summary');await s.click('#help a[href^="/friends/invite"]');await s.waitForURL(/\/friends\/invite/);
  if(!s.url().includes('job='+hVis)){ // the chat offers this client's next visit; this step is about its own one
    const other=s.locator('main a:has-text("It is another job")');if(await other.count()){await other.click();await s.waitForURL(u=>!u.search.includes('job='));}
    await s.click('main summary:has-text("Is it for one of your visits?")');await s.click('a.chip[href*="job='+hVis+'"]');await s.waitForURL(new RegExp('job='+hVis));}
  await s.waitForFunction(()=>document.querySelector('select[name=at]')?.value==='13:00',null,{timeout:8000}).catch(async()=>{throw new Error('the start time of the visit is not in the form: '+await s.inputValue('select[name=at]'));});
  if(await s.inputValue('input[name=day]')!==hDay)throw new Error('the day of the visit is not in the form');
  await s.selectOption('select[name=who]',tomId2);await s.selectOption('select[name=hours]','2');await s.fill('textarea[name=task]','Panel swap, need a hand to pull the new cable.');
  await s.fill('input[name=pay]','$120, paid the same day');await s.click('button:has-text("Send the invite")');await s.waitForURL(/\/friends\/job\/[0-9a-f-]{36}/);
  const job=s.url().match(/job\/([0-9a-f-]{36})/)[1];await t.goto(B+'/account');await t.waitForSelector('.do-list a[href="/friends/job/'+job+'"]');await t.goto(B+'/friends/job/'+job);
  const asked=await t.textContent('main');if(!/San Carlos/.test(asked)||/12 Oak/.test(asked)||/Anna|client@test/.test(asked))throw new Error('the invite shows the street or the client before the answer');
  if(!/1:00\sPM/.test(asked)||!asked.includes('$120, paid the same day'))throw new Error('the invite does not show the hour of the visit or the pay: '+asked.slice(0,400));
  // Enter in the words answers nothing: the answer is only a pressed button
  await t.fill('textarea[name=words]','I bring a ladder');await t.press('textarea[name=words]','Enter');await t.waitForTimeout(400);
  if(sql("select status from job_invites where id='"+job+"'")!=='asked')throw new Error('Enter in the words answered the invite');
  await t.click('main button:has-text("Yes, I’ll come")');await t.waitForSelector('text=12 Oak St');if(sql("select status from job_invites where id='"+job+"'")!=='yes')throw new Error('the yes is not saved');
  for(const p of [s,t]){await p.goto(B+'/account/calendar');await p.waitForSelector('.cal-row.s-confirmed[href="/friends/job/'+job+'"]');}
  sql("insert into neighbor_settings (user_id,open,city,scope) values ('"+anId+"',true,'San Carlos','city'),('"+giId+"',true,'San Carlos','city') on conflict (user_id) do update set open=true, city='San Carlos', scope='city', interests='{}'");
  const nConv=sql("insert into conversations (client_id,peer_id) values ('"+anId+"','"+giId+"') returning id").split('\n')[0];
  await c.goto(B+'/pro/'+sql("select slug from pros where id='"+maxId+"'"));await c.click('details.send-pro > summary');
  await c.selectOption('details.send-pro select[name=to]','conv:'+nConv);await c.fill('details.send-pro input[name=note]','Fixed my water heater, fair price.');await c.click('details.send-pro button:has-text("Send in a chat")');
  await c.waitForURL(u=>u.pathname==='/messages/'+nConv);await c.waitForSelector('a.chat-link');
  const lk=await c.getAttribute('a.chat-link','href');if(!/^\/[a-z0-9-]+$/.test(lk))throw new Error('the pro link in the chat is not a site path: '+lk);
  if(sql("select flagged::text from messages where conversation_id='"+nConv+"' order by id desc limit 1")!=='false')throw new Error('a NovaFides link was flagged as contact details');
  sql("insert into messages (conversation_id,sender_id,body) values ('"+nConv+"','"+anId+"','see https://novafides.pro.example.com/x')");
  if(sql("select flagged::text from messages where conversation_id='"+nConv+"' order by id desc limit 1")!=='true')throw new Error('a look-alike link was not flagged');
  await c.goto(B+'/messages');for(const x of ['Neighbors','My pros'])if(!(await c.textContent('.social-strip')).includes(x))throw new Error('Messages lacks the '+x+' shortcut');
  await s.goto(B+'/messages');for(const x of ['My pro friends','Pros I need','Pro Lounge'])if(!(await s.textContent('.social-strip')).includes(x))throw new Error('pro Messages lacks the '+x+' shortcut');
  step('pro network: Max keeps Tom in Pros I need from Tom\u2019s page and invites him to a visit: its day and its 1 PM come along; Tom sees the city, the hour and the pay, says yes and reads the street, and the job stands in both calendars; Anna sends Max to her neighbor as a link that opens here and is not flagged; Messages has the social shortcuts');}
 // "My pros" by link
 sql("insert into pro_saves (user_id,pro_id,status) select u.id,'"+maxId+"','saved' from auth.users u where u.email='client@test.local' on conflict (user_id,pro_id) do update set status='saved'");
 await c.goto(B+'/my-pros');await c.click('.share-list button:has-text("Create a link")');await c.waitForSelector('.share-list code');
 const shTok=sql("select token from pro_lists");const guestCtx=await b.newContext();const g2=await guestCtx.newPage();
 await g2.goto(B+'/my-pros/shared/'+shTok);await g2.waitForSelector('.shared-pro >> text=Max Solo');const g2t=await g2.textContent('main');
 if(!g2t.includes('Pros Anna trusts')||!g2t.includes('Hired'))throw new Error('shared list lacks the owner name or the hired mark');
 if(/client@test\.local|\$\d/.test(g2t))throw new Error('shared list leaks private details');
 // an area or "online" place that claims a license shows only with a checked license: saved list, shared list, pro page
 {const was=sql("select coalesce(area,'')||'|'||license_status||'|'||coalesce(online_area,'')||'|'||coalesce(online_until::text,'') from pros where slug='max'").split('|');
  sql("update pros set area='Licensed and bonded in San Jose', online_area='Licensed contractor zone', online_until=now()+interval '1 hour', license_status='expired' where slug='max'");
  try{await c.goto(B+'/my-pros');const mt=await c.textContent('main');if(!mt.includes('Max Solo')||mt.includes('Licensed and bonded'))throw new Error('my pros shows an area that claims a license without one');
   await g2.goto(B+'/my-pros/shared/'+shTok);await g2.waitForSelector('.shared-pro >> text=Max Solo');if((await g2.textContent('main')).includes('Licensed and bonded'))throw new Error('shared list shows an area that claims a license without one');
   const an2=await b.newPage();await an2.goto(B+'/pro/max');const pg=await an2.content();await an2.close();
   if(pg.includes('Licensed contractor zone')||pg.includes('Licensed and bonded in San Jose'))throw new Error('pro page shows an online place or area that claims a license without one');
   // letters that only look Latin hide an online place for everyone; a language with a license word never shows (also not in Google data); an honest place shows
   sql("drop table if exists e2e_lang_keep; create table e2e_lang_keep as select id, languages from pros where slug='max'");
   sql("update pros set online_area='San Jose \u00b7 Licen\ua731ed plumber', languages=array['English','Licensed and bonded plumber'] where slug='max'");
   const an3=await b.newPage();await an3.goto(B+'/pro/max');const pg3=await an3.content();
   if(pg3.includes('Licen\ua731ed'))throw new Error('pro page shows an online place with look-alike letters');
   if(pg3.includes('Licensed and bonded plumber'))throw new Error('pro page (or its Google data) shows a language that claims a license');
   if(!(await an3.textContent('.tchips')).includes('English'))throw new Error('pro page lost the honest language');
   // a Cyrillic letter that looks like a Latin "c" (U+0441) hides the online place too (a Codex find)
   sql("update pros set online_area='San Jose \u00b7 Li\u0441ensed plumber' where slug='max'");await an3.goto(B+'/pro/max');
   if((await an3.content()).includes('Li\u0441ensed'))throw new Error('pro page shows an online place with a Cyrillic look-alike letter');
   await an3.waitForSelector('.onl:has-text("Online now")');
   sql("update pros set online_area='Sunnyvale' where slug='max'");await an3.goto(B+'/pro/max');await an3.waitForSelector('.onl:has-text("Online in Sunnyvale")');await an3.close();}
  finally{sql(`update pros set area='${was[0].replace(/'/g,"''")}', license_status='${was[1]}', online_area=${was[2]?`'${was[2].replace(/'/g,"''")}'`:'null'}, online_until=${was[3]?`'${was[3]}'`:'null'} where slug='max'`);
   sql("update pros p set languages=k.languages from e2e_lang_keep k where p.id=k.id; drop table if exists e2e_lang_keep");}}
 await c.click('.share-list button:has-text("Turn the link off")');await c.waitForSelector('.share-list button:has-text("Create a link")');
 await g2.goto(B+'/my-pros/shared/'+shTok);await g2.waitForSelector('text=This link is switched off');await guestCtx.close();
 step('my pros by link: Anna creates a link, a guest sees only her saved pros with the Hired mark, turning the link off closes it; an area or online place that claims a license is hidden there and on the pro page without a checked license; an online place with look-alike letters and a language with a license word are never shown, an honest online place is');
 // company job: the office is rated apart from the technician
 {const cb=sql("select id from bookings where company_id is not null and client_id=(select id from profiles where full_name='Anna Client') and pro_id is not null order by created_at limit 1");
  sql("update bookings set status='done', done_at=now() where id='"+cb+"'");
  await c.goto(B+'/orders/'+cb);await c.click('button:has-text("Confirm the job is complete")');await c.waitForSelector('form.quick-review');await c.click('form.quick-review .star-pick label >> nth=3');await c.click('form.quick-review summary:has-text("Rate each skill")');await c.selectOption('form.quick-review select[name=punctuality]','4');await c.click('.qr-office .star-pick label >> nth=4');await c.click('.quick-review button:has-text("Post review")');await c.waitForSelector('text=your review is saved');
  if(sql("select office_score||'|'||punctuality from reviews where booking_id='"+cb+"'")!=='5|4')throw new Error('office score not saved apart from the technician');
  sql("update reviews set publish_at=now()-interval '1 minute' where booking_id='"+cb+"'");
  await c.goto(B+'/company/'+sql("select slug from companies where name='Peninsula Pipe Co'"));const cards=await c.$$eval('.co-scores > .card',(els)=>els.map((e)=>e.textContent.replace(/\s+/g,' ').trim()));const off=cards.find((t)=>t.startsWith('Office')),tech=cards.find((t)=>t.startsWith('Technicians'));
  if(!off||!off.includes('1 rating')||off.includes('★'))throw new Error('company page lacks a separate office rating (one rating: the count, no average yet): '+cards.join(' | '));
  {const tm=tech&&tech.match(/(\d+) reviews?/);if(!tm||/★/.test(tech)!==(Number(tm[1])>=3))throw new Error('technicians score: the average shows only from 3 reviews: '+cards.join(' | '));}
  step('company job: Anna rates Tom 4★ and the office 5★ separately; the company page shows Office and Technicians apart');}
 // moderation journal
 await a.goto(B+'/admin?journal=200');await a.waitForSelector('.admin-log');const jl=await a.textContent('.admin-log');
 if(!jl.includes('Pro approved')||!jl.includes('Max Solo')||!jl.includes('Company approved')||!jl.includes('Peninsula Pipe Co'))throw new Error('journal lacks approvals: '+jl.slice(0,300));
 step('moderation journal: approvals of the company and both pros are written down with names ('+sql("select count(*) from admin_log")+' entries)');
 await o.goto(B+'/business');await o.screenshot({path:D+'e_business.png',fullPage:true});
 // one account, two sides: Max switches to hiring → client tabs; back to work → pro tabs
 await s.goto(B+'/account');await s.click('.mode-switch button:has-text("Hiring")');await s.waitForURL(B+'/');
 if(!(await s.locator('.bnav a[href="/my-pros"]').count()))throw new Error('hiring mode did not show client tabs');
 if(!(await s.textContent('.acct summary')).includes('Hiring'))throw new Error('current role not shown next to the account name');
 await s.goto(B+'/account');await s.click('.mode-switch button:has-text("Working as a pro")');await s.waitForURL(/\/account$/);
 if(!(await s.locator('.bnav a[href="/account/calendar"]').count()))throw new Error('work mode did not bring back pro tabs');
 step('one account, two sides: Max switches to Hiring (client tabs, role next to the name) and back to work');
 // a technician leaves: the office removes Tom → office access closes, his open company visit goes back to the office, Anna is told
 {const tid=sql("select id from pros where display_name='Tom Tech'"),cid=sql("select id from companies where name='Peninsula Pipe Co'"),aid=sql("select id from profiles where full_name='Anna Client'");
  const ob=sql("insert into bookings (client_id, company_id, pro_id, status, chosen_by, starts_at, address) values ('"+aid+"','"+cid+"','"+tid+"','confirmed','client',now()+interval '9 days','12 Leave St') returning id").split('\n')[0];
  await o.goto(B+'/business/team');const row=o.locator('#team ~ .list .card:has-text("Tom Tech")');await row.locator('.rm-member summary').click();await row.locator('button:has-text("Remove from team")').click();
  await o.waitForSelector('text=is back in Open jobs');
  if(sql("select count(*) from company_members where profile_id='"+tid+"'")!=='0'||sql("select company_id is null from pros where id='"+tid+"'")!=='t')throw new Error('Tom still on the team');
  if(sql("select status||'|'||(pro_id is null) from bookings where id='"+ob+"'")!=='assigning|true')throw new Error('open visit not back to the office');
  if(sql("select count(*) from notifications where user_id='"+aid+"' and body like 'Your technician is no longer with Peninsula Pipe Co%'")!=='1')throw new Error('client not told');
  // back in Open jobs (found by its id), and until a technician confirms it again the office sees only the area
  await o.goto(B+'/business');
  {const card=o.locator('#job-'+ob);if(!(await card.count()))throw new Error('visit not in Open jobs');
   if((await o.textContent('main')).includes('12 Leave St'))throw new Error('the street shows before a technician confirms again');
   if(!(await card.textContent()).includes('area: the exact address once the visit is confirmed'))throw new Error('no area note on the waiting visit');
   if(sql("select address from booking_address where booking_id='"+ob+"'")!=='12 Leave St')throw new Error('the full address was not kept for the client');}
  await t.goto(B+'/account/profile');if((await t.textContent('main')).includes('You work with'))throw new Error('Tom still sees the company');
  step('the office removes Tom: team row and company link gone, his open visit is back in Open jobs (area only until confirmed), Anna is told');}
}catch(e){console.log('FAIL',e.message);process.exitCode=1}
// a page error (React, a failed script) fails the run too, even when the page recovered and every later check passed
if(errs.length){console.log('FAIL page errors:\n'+errs.join('\n'));process.exitCode=1}else console.log('no page errors');await b.close()})();
