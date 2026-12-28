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
global.fetch=async url=>{assert.equal(url,'/api/house/'+lang);requestCount++;return {ok:true,json:async()=>all}};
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
 let rooms=0,things=0,jobs=0,guides=0,steps=0,words=0;
 const jump=async h=>act(async()=>{win.history.replaceState({},'', '/?h='+h);win.dispatchEvent(new win.PopStateEvent('popstate'))});
 await jump('kitchen');
 for(const room of all.rooms) {
   await click('.hs-rooms a[href="/?h='+room.id+'#house"]');rooms++;
   assert.ok($('.hs-rooms a[aria-current=true]').href.includes('?h='+room.id+'#'));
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
       const url='/search?svc='+p.s+'&h='+item+'.'+p.id;
       assert.equal($('.hs-pins a[data-p="'+i+'"]').getAttribute('href'),url);
       const hit='.hs-pane a[data-p="'+i+'"]';assert.equal($(hit).getAttribute('href'),url);target='';
       await click(hit);assert.equal(target,url);jobs++;
       await jump(item);
     }
     await jump(room.id);
   }
 }
 console.log('PASS',lang,width,'px',guides,'guide openings,',steps,'steps,',words,'custom searches,',rooms,'rooms,',things,'things,',jobs,'problem clicks and matching pin links; room downloads',requestCount);
 await act(async()=>root.unmount());win.close();
})().catch(e=>{console.error(e);process.exitCode=1});
