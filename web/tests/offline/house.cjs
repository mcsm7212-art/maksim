// Run in web/ with jsdom available; no network, profiles, or actual backend.
// React mounts the real component. jsdom supplies events and history, not visual layout.
// Example with optional jsdom@31 installed in an isolated test directory:
// NODE_PATH=/path/to/test/node_modules node tests/offline/house.cjs --modern --wide --lang=ru
const {resolve}=require('node:path');
const {JSDOM}=require('jsdom'), assert=require('node:assert/strict');
const lang=process.argv.find(x=>x.startsWith('--lang='))?.slice(7)??'en';
const width=process.argv.includes('--wide')?1366:390;
const win=new JSDOM('<div id="root"></div>',{url:'https://demo.invalid/'}).window;
Object.assign(global,{window:win,document:win.document,innerWidth:width,devicePixelRatio:1,matchMedia:()=>({matches:true}),requestAnimationFrame:()=>1,cancelAnimationFrame(){},IS_REACT_ACT_ENVIRONMENT:true});
for(const k of ['HTMLElement','HTMLAnchorElement','Image','AbortController','localStorage','Event'])global[k]=win[k];
win.HTMLCanvasElement.prototype.getContext=()=>process.argv.includes("--modern")?new Proxy({},{get:()=>()=>{}}):null;
win.HTMLImageElement.prototype.decode=()=>Promise.resolve();
win.HTMLElement.prototype.getBoundingClientRect=()=>({left:0,top:0,width:global.innerWidth,height:750});
if(process.argv.includes('--modern'))global.ResizeObserver=class {observe(){}disconnect(){}};
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');
let target='',all,requestCount=0;
const counts=[],near={count:3,location:'Pleasanton',loc:'94566',reason:'ok'};
let answer=async()=>near;
global.fetch=async (url,options)=>{
 if(url.startsWith('/api/house/matches?')) {
   counts.push({params:new URL(url,'https://demo.invalid').searchParams,signal:options.signal});
   assert.equal(options.cache,'no-store');
   const result=await answer();
   return {ok:true,json:async()=>result};
 }
 assert.equal(url,'/api/house/'+lang);requestCount++;return {ok:true,json:async()=>all};
};
const stubs={'server-only':{},'next/link':({prefetch,...p})=>React.createElement('a',p),'next/navigation':{usePathname:()=>'/search',useSearchParams:()=>new URLSearchParams('trade=plumbing&new=1'),useRouter:()=>({push:url=>{target=url},replace:url=>{target=url}})},'./I18n':{useT:()=>s=>s}};
const load=require('./render.cjs')(stubs);
const H=load(resolve('lib/house.ts')), House=load(resolve('components/house/House.tsx')).default;
const text=Object.fromEntries('back close pick more na other otherAsk otherHint find looking done mainValve not title hint picture list prev next'.split(' ').map(k=>[k,k]));
all=H.houseAll(lang);
const root=createRoot(document.getElementById('root')), $=s=>document.querySelector(s);
const click=async selector=>{const el=$(selector);assert.ok(el,selector);await act(async()=>el.click());};
const props={lang,first:H.houseRoom('kitchen',lang),rooms:H.houseRoomNames(lang),labels:all.labels,guides:H.houseGuideNames(lang),more:H.houseMore(lang),text};
(async()=>{
 const controls=load(resolve('components/SearchControls.tsx')).default;
 await act(async()=>root.render(React.createElement(controls,{sort:'best',filters:['lic'],langs:[],lang:'',max:'',kinds:{all:3,co:1,solo:2},hasPrice:false,place:false})));
 $('.where1 input[name=loc]').value='Belmont';await click('.where1 button');
 const dest=new URL(target,'https://demo.invalid');assert.equal(dest.searchParams.get('loc'),'Belmont');assert.equal(dest.searchParams.get('sort'),'near');
 await click('button[name=f][value="lic,tomorrow"]');await click('button[name=f][value="lic,weekend"]');
 assert.equal(new URL(target,'https://demo.invalid').searchParams.get('f'),'lic,weekend');
 assert.equal(new URLSearchParams(decodeURIComponent(document.cookie.split('=')[1])).get('f'),'lic');
 console.log('PASS React location, Tomorrow to Weekend, saved filters');
 const {default:Toggle,CompareBar}=load(resolve('components/CompareToggle.tsx'));
 const buttons=['demo-a','demo-b','demo-c','demo-d'].map(slug=>React.createElement(Toggle,{slug,name:slug,key:slug}));
 await act(async()=>root.render([...buttons,React.createElement(CompareBar,{label:'Compare',svc:'faucet-replacement',key:'bar'})]));
 const box=i=>document.querySelectorAll('.cmp-t input')[i];await act(async()=>box(0).click());
 localStorage.setItem('nf_cmp',JSON.stringify([{slug:'demo-a',name:'demo-a'},{slug:'demo-b',name:'demo-b'}]));
 await act(async()=>box(2).click());assert.ok(box(1).checked&&box(3).disabled);
 assert.equal($('.cmp-bar a').getAttribute('href'),'/compare?p=demo-a,demo-b,demo-c&svc=faucet-replacement');
 await act(async()=>box(1).click());assert.ok(!box(3).disabled);
 await click('.cmp-bar button');assert.ok(!$('.cmp-bar'));console.log('PASS React comparison selection, stale tab, limit, removal, clear');
 await act(async()=>root.render(React.createElement(House,props)));assert.ok($('.hs-stu.hs-live'));
 await click('.hs-dots a[data-h="kitchen.sink"]');assert.ok($('.hs-pane .hs-row[data-p]'),'mobile room label opens the problems');
 let rooms=0,things=0,jobs=0,guides=0,steps=0,words=0,moreJobs=0;
 const jump=async h=>act(async()=>{win.history.replaceState({},'', '/?h='+h);win.dispatchEvent(new win.PopStateEvent('popstate'))});
 const card=()=>$('.hs-match'),link=()=>$('.hs-results'),panel=()=>$('.hs-pane'),status=()=>$('.hs-summary strong').textContent;
 const row=i=>'.hs-pane [data-p="'+i+'"]',pin=i=>'.hs-pins [data-p="'+i+'"]';
 const pop=async(fn)=>act(async()=>{
   const next=new Promise((done,fail)=>{const timer=setTimeout(()=>fail(Error('No popstate')),1000);win.addEventListener('popstate',()=>{clearTimeout(timer);done()},{once:true})});
   fn();await next;
 });
 const esc=()=>document.activeElement.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const point=(el,event)=>el.dispatchEvent(new win.PointerEvent(event,{pointerType:'mouse',bubbles:true}));
 const at=()=>new URL(win.location.href).searchParams.get('h');
 const sample=async (i,m)=>{answer=async()=>m;target='';await click(row(i));assert.equal(target,'');assert.ok(!link().hidden);assert.equal(card().dataset.reason,m.reason);};
 // A failed first download or a double tap must never add a phantom entry before the guide.
 const guideSelector='.hs-pane [data-guide="sink"]', guideId=()=>new URL(win.location.href).searchParams.get('g');
 const previousFetch=global.fetch, beforeGuide=win.history.length;
 global.fetch=async()=>{throw new Error('offline')};
 await click(guideSelector);
 assert.ok($('.hs-pane [data-guide-error][role=alert]'));assert.equal(guideId(),null);assert.equal(win.history.length,beforeGuide);
 global.fetch=previousFetch;
 await act(async()=>{const b=$(guideSelector);b.click();b.click()});
 assert.equal(guideId(),'sink');assert.equal(win.history.length,beforeGuide+1);
 assert.equal($('.hs-pane h2').textContent,all.guides.find(g=>g.id==='sink').t);
 await pop(()=>$('.hs-bk').click());assert.equal(guideId(),null);assert.equal(at(),'kitchen.sink');assert.ok($(guideSelector));
 await click(guideSelector);assert.equal(guideId(),'sink');
 await pop(()=>win.history.back());assert.equal(guideId(),null);assert.ok($(guideSelector));
 win.history.replaceState({},'', '/?h=kitchen.sink&g=sink');
 await act(async()=>root.render(React.createElement(House,{...props,key:'direct-guide',open:'sink'})));
 assert.equal($('.hs-pane h2').textContent,all.guides.find(g=>g.id==='sink').t);
 await click('.hs-bk');assert.equal(guideId(),null);assert.equal(at(),'kitchen.sink');assert.ok($(guideSelector));
 console.log('PASS guide offline retry, double tap, browser Back and direct link Back');
 await jump('bathroom');
 await click('.hs-things [data-h="bathroom.toilet"]');target='';
 assert.equal(at(),'bathroom.toilet');assert.ok(card().hidden);assert.ok($('.hs-bk').textContent.includes('back'));
 await act(async()=>{point($(pin(0)),'pointerover');point($(pin(0)),'pointerout');await wait(195)});
 assert.equal(counts.length,0,'A passing pointer does not fetch');
 await act(async()=>{point($(row(0)),'pointerover');await wait(195)});
 assert.equal(counts.length,1);assert.equal(at(),'bathroom.toilet');assert.equal(target,'');assert.ok(!card().hidden);
 assert.equal(counts[0].params.get('svc'),'toilet-installation-replacement');
 assert.equal(status(),lang==='ru'?'3 мастера рядом':lang==='es'?'3 profesionales cerca':'3 pros nearby');
 assert.ok($('.hs-place').textContent.includes('Pleasanton'));
 await act(async()=>{point($(row(0)),'pointerout');point(link(),'pointerover');await wait(195)});
 assert.ok(!card().hidden);assert.equal(target,'');
 await act(async()=>esc());assert.ok(card().hidden);assert.equal(at(),'bathroom.toilet');
 await act(async()=>$(row(1)).focus());assert.ok(!card().hidden,'Keyboard focus previews the problem');
 await click(pin(1));assert.equal(target,'');assert.equal(at(),'bathroom.toilet.clog');
 assert.ok($(row(1)).classList.contains('on'));assert.ok($(pin(1)).classList.contains('on'));
 const firstCta=link().getAttribute('href'),firstTitle=$('.hs-summary b').textContent;
 await act(async()=>{
   $(row(1)).focus();
   point($(row(2)),'pointerover');point($(row(2)),'pointermove');await wait(205);
 });
 assert.equal(at(),'bathroom.toilet.clog');assert.equal(link().getAttribute('href'),firstCta,'Pinned choice survives crossing other rows');
 assert.equal($('.hs-summary b').textContent,firstTitle);assert.equal($(row(1)).getAttribute('aria-expanded'),'true');
 await act(async()=>$(row(2)).focus());
 assert.equal(at(),'bathroom.toilet.runs','Keyboard focus remains available');assert.ok(link().href.includes('h=bathroom.toilet.runs'));
 await click(row(1));await click(row(1));assert.equal(target,'','Repeated press still previews');await click('.hs-results');
 assert.ok(target.includes('h=bathroom.toilet.clog&nearby=1&loc=94566'));
 await pop(()=>win.history.back());assert.equal(at(),'bathroom.toilet');assert.ok(card().hidden);
 await pop(()=>win.history.forward());assert.equal(at(),'bathroom.toilet.clog');assert.ok(!card().hidden);
 await pop(esc);assert.equal(at(),'bathroom.toilet');assert.ok(card().hidden);
 await click(row(0));await pop(()=>$('.hs-bk').click());assert.equal(at(),'bathroom.toilet');
 await pop(()=>$('.hs-bk').click());assert.equal(at(),'bathroom');assert.ok(panel().hidden);
 await click('.hs-things [data-h="bathroom.toilet"]');await click(row(1));await click(row(2));
 await pop(()=>$('.hs-head [data-exit]').click());assert.equal(at(),'bathroom');assert.ok(panel().hidden);
 await jump('garage');
 await click('.hs-things [data-h="garage.softener"]');
 await click('.hs-things [data-h="garage.washer"]');
 await click('.hs-things [data-h="garage.utilitySink"]');
 assert.equal(at(),'garage.utilitySink');
 await pop(()=>win.history.back());assert.equal(at(),'garage.washer','Browser Back retraces items');
 await pop(()=>win.history.forward());assert.equal(at(),'garage.utilitySink');
 await pop(()=>$('.hs-bk').click());
 assert.equal(at(),'garage','The room button skips previously selected items');assert.ok(panel().hidden);
 await jump('garage.washer');
 await click('.hs-things [data-h="garage.utilitySink"]');
 await pop(esc);assert.equal(at(),'garage','Direct item link can still exit to the room');
 await jump('bathroom.toilet');
 const blank={count:null,location:null,loc:null};
 await sample(3,{...blank,reason:'demo'});assert.ok(!link().href.includes('nearby='));assert.ok(!/\d/.test(status()));
 await sample(4,{...near,count:0});assert.ok(!link().href.includes('nearby='));
 await sample(5,{...near,count:null,reason:'outside'});assert.ok(!$('.hs-zip').hidden);assert.ok(!link().href.includes('nearby='));
 answer=async()=>{throw new Error('Offline')};await click(row(6));assert.equal(card().dataset.reason,'unavailable');
 assert.ok(!link().href.includes('nearby='));assert.ok(!/\d/.test(status()));
 let late;answer=()=>new Promise(done=>{late=done});await click(row(7));
 assert.equal(card().dataset.reason,'loading');assert.ok(link().hidden);assert.ok(!link().hasAttribute('href'));
 const pending=counts.at(-1);await sample(8,{...blank,reason:'location'});assert.ok(pending.signal.aborted);
 await act(async()=>late(near));assert.equal(card().dataset.reason,'location');assert.ok(!$('.hs-zip').hidden);
 answer=async()=>({...near,count:1});$('.hs-zip input').value='94566';await click('.hs-zip button');
 assert.equal(counts.at(-1).params.get('loc'),'94566');assert.ok(status().includes('1 '));assert.ok(link().href.includes('&nearby=1&loc=94566'));
 assert.ok(!$('.hs-place').hidden);await click('.hs-place');assert.ok(!$('.hs-zip').hidden);assert.equal(document.activeElement,$('.hs-zip input'));
 await pop(()=>$(".hs-dismiss").click());assert.ok(card().hidden);
 console.log('PASS hover, keyboard, back and forward, counts, no results, offline, demo, ZIP and stale request');
 answer=async()=>near;
 await jump('bathroom.toilet');await click(pin(0));
 await pop(()=>$('.hs-head [data-exit]').click());
 assert.equal(at(),'bathroom','Exit from a deep link goes straight to the room');assert.ok(panel().hidden);
 for(const group of props.more){
   const scope='details[data-more="'+group.id+'"] ';
   await click(scope+'summary');assert.ok($(scope).open);
   for(const s of group.l) {
     const item=scope+'[data-svc="'+s.id+'"]';
     target='';await click(item);assert.equal(target,'');
     assert.equal($(scope+'.hs-summary b').textContent,s.n);
     assert.equal($(item).getAttribute('aria-expanded'),'true');
     await click(scope+'.hs-results');assert.equal(target,'/search?svc='+s.id+'&new=1&nearby=1&loc=94566');
     moreJobs++;
   }
   const pinned=$(scope+'.hs-results').href;
   await act(async()=>{point($(scope+'[data-svc]'),'pointerover');await wait(205)});
   assert.equal($(scope+'.hs-results').href,pinned);
   await click(scope+'.hs-dismiss');assert.ok($(scope+'.hs-inline').hidden);
   await click(scope+'summary');
 }
 console.log('PASS',moreJobs,'outside and whole-house jobs');
 await jump('kitchen');
 for(const room of all.rooms) {
   await click('.hs-rooms a[href="/?h='+room.id+'&loc=94566#house"]');rooms++;
   assert.ok($('.hs-rooms a[aria-current=true]').href.includes('?h='+room.id+'&loc=94566#'));
   for(const z of room.z) {
     const item=room.id+'.'+z.id;
     await click('.hs-things a[data-h="'+item+'"]');things++;
     assert.equal($('.hs-pane h2').textContent,z.n);
     if(z.g){
       await click('.hs-pane [data-guide]');
       const guide=all.guides.find(g=>g.id===z.g);
       assert.equal($('.hs-pane h2').textContent,guide.t);guides++;
       for(let step=0;step<(guide.vs?.length??0);step++){
         const selector='.hs-pane button[data-step="'+step+'"]';
         await click(selector);assert.equal($(selector).getAttribute('aria-pressed'),'true');steps++;
       }
       await jump(item);
     }
     await click('.hs-pane button[data-other]');
     $('#hs-own-q').value='Demo job';target='';
     await click('form.hs-own button[type=submit]');
     const custom=new URL(target,'https://demo.invalid');
     assert.equal(custom.searchParams.get('h'),item);assert.equal(custom.searchParams.get('q'),'Demo job');words++;
     await jump(item);
     for(const [i,p] of z.p.entries()){
       const url='/search?svc='+p.s+'&h='+item+'.'+p.id+'&nearby=1&loc=94566';
       const hit=row(i);target='';
       assert.equal($(pin(i)).tagName,'BUTTON');assert.equal($(hit).tagName,'BUTTON');
       await click(hit);assert.equal(target,'');assert.equal(link().getAttribute('href'),url);
       assert.equal($('.hs-summary b').textContent,p.n);assert.equal($(hit).getAttribute('aria-expanded'),'true');
       if (p.d) assert.ok(!$('.hs-alert').hidden && $('.hs-alert').textContent.length>0);
       if (p.d==='gas') assert.ok($('.hs-alert').textContent.includes('911'));
       if (p.id==='new' && z.id==='toilet') assert.ok($('.hs-alert').hidden);
       await click(pin(i));assert.equal(target,'');assert.equal(link().getAttribute('href'),url);
       await click('.hs-results');assert.equal(target,url);jobs++;
       await jump(item);
     }
     await jump(room.id);
   }
 }
 // Another tab can change the shared cookie while this one is still on the original ZIP.
 document.cookie='nf_loc=94040; path=/';
 win.history.replaceState({},'', '/?loc=94566');
 const located=React.createElement(House,{...props,key:'located',place:'94566',open:'sink'});
 const fallback=document.createElement('div');
 fallback.innerHTML=require('react-dom/server').renderToStaticMarkup(located);
 for(const selector of ['.hs-rooms a','.hs-dots a','.hs-things a','.hs-nojs > a','.hs-nojs details a','.hs-out details a']){
   const links=fallback.querySelectorAll(selector);assert.ok(links.length,selector);
   for(const a of links)assert.equal(new URL(a.href).searchParams.get('loc'),'94566',selector);
 }
 await act(async()=>root.render(located));
 await click('.hs-things [data-h="kitchen.sink"]');
 await click('.hs-pane button[data-other]');
 $('#hs-own-q').value='Demo job';target='';
 await click('form.hs-own button[type=submit]');
 assert.equal(new URL(target,win.location.href).searchParams.get('loc'),'94566');
 console.log('PASS explicit ZIP survives fallback links and custom search despite a different cookie');
 // A ZIP explicitly checked in a room is the place for the whole page, including typed and outside jobs.
 const SearchBox=require('./render.cjs')({...stubs,'./Icon':()=>null,'./GasAlert':()=>null,'./DangerNote':()=>null,
   './I18n':{...stubs['./I18n'],useLang:()=>lang},'@/lib/drafts':{newPerson:()=>false,oldWords:()=>false}
 })(resolve('components/SearchBox.tsx')).default;
 win.history.replaceState({},'', '/?loc=94566');
 await act(async()=>root.render(React.createElement(React.Fragment,null,
   React.createElement('div',{className:'hero'},React.createElement(SearchBox,{fresh:true,loc:'94566'})),
   React.createElement(House,{...props,key:'shared',place:'94566'}))));
 const hero=$('.hero input[name=loc]'), addr=()=>new URL(win.location.href).searchParams.get('loc');
 const inputPlace=async value=>act(async()=>{
   Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set.call(hero,value);
   hero.dispatchEvent(new win.Event('input',{bubbles:true}));
 });
 const houseLinks=()=>[...document.querySelectorAll('.hs-rooms a,.hs-dots a,.hs-things a')].map(a=>new URL(a.href).searchParams.get('loc'));
 const setZip=async (scope,value)=>{
   await click(scope+'.hs-place');
   assert.ok($(scope+'.hs-results').hidden,'Hide the old location until the new ZIP is checked');
   $(scope+'.hs-zip input').value=value;
   await click(scope+'.hs-zip button');
 };
 answer=async()=>{const loc=counts.at(-1).params.get('loc');return loc?{...near,location:loc,loc}:{...blank,reason:'location'}};
 await click('.hs-things [data-h="kitchen.sink"]');await click(row(0));
 await setZip('.hs-pane ','94040');
 assert.equal(hero.value,'94040');assert.equal(addr(),'94040');assert.ok(document.cookie.includes('nf_loc=94040'));
 assert.ok(houseLinks().every(x=>x==='94040'));
 await pop(()=>$('.hs-bk').click());assert.equal(at(),'kitchen.sink');assert.equal(addr(),'94040');
 await click('.hs-pane button[data-other]');$('#hs-own-q').value='Demo job';target='';
 await click('form.hs-own button[type=submit]');assert.equal(new URL(target,win.location.href).searchParams.get('loc'),'94040');
 await pop(()=>$('.hs-bk').click());await pop(()=>$('.hs-bk').click());assert.equal(addr(),'94040');
 const outside='details[data-more="'+props.more[0].id+'"] ';
 await click(outside+'summary');await click(outside+'[data-svc]');assert.equal(counts.at(-1).params.get('loc'),'94040');
 await setZip(outside,'94002');assert.equal(hero.value,'94002');assert.equal(addr(),'94002');
 await click('.hs-things [data-h="kitchen.sink"]');await click(row(1));assert.equal(counts.at(-1).params.get('loc'),'94002');
 await pop(()=>$('.hs-head [data-exit]').click());assert.equal(at(),'kitchen');assert.equal(addr(),'94002');
 await inputPlace('94568');assert.ok(houseLinks().every(x=>x==='94568'));
 await click(outside+'[data-svc]');assert.equal(counts.at(-1).params.get('loc'),'94568');
 await inputPlace('San Jose');assert.ok($(outside+'.hs-inline').hidden);assert.ok(houseLinks().every(x=>x==='San Jose'));
 await inputPlace('');assert.equal(addr(),null);assert.ok(houseLinks().every(x=>x===null));assert.ok(!document.cookie.includes('nf_loc='));
 await click('.hs-things [data-h="kitchen.sink"]');await click(row(1));assert.equal(counts.at(-1).params.get('loc'),null);
 assert.ok(!$('.hs-pane .hs-zip').hidden);
 console.log('PASS one place across previews, links, custom jobs, Back, hero edits and clear');
 console.log('PASS',lang,width,'px',guides,'guide openings,',steps,'steps,',words,'custom searches,',rooms,'rooms,',things,'things,',jobs,'previews, pin clicks and explicit results links; room downloads',requestCount);
 await act(async()=>root.unmount());win.close();
})().catch(e=>{console.error(e);process.exitCode=1});
