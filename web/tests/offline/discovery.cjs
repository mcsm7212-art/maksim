// Run in web with Node.js after npm ci. No browser, network or credentials required.
// Transpile the actual search page, controls and comparison component in memory.
// Inspect the JSX results, trigger event handlers and supply in-memory demo data.
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const stubs={};
const load=require('./render.cjs')(stubs,(path,name)=>{
  if (path.endsWith('/components/ProCard')) return proCard;
  if ((path.includes('/components/') && !path.endsWith('SearchControls') && !path.endsWith('CompareToggle')) || path.endsWith('/AlertAnswer')) return name;
});
let query, action, stored='', cookie='', pros=[], own=[], names=[], saves=new Map(), blocked=new Set();
const field = {value:'Belmont',focus(){}};
global.fetch=async()=>{throw Error('Network off')};
global.localStorage={getItem:()=>stored, setItem:(_,v)=>{stored=v}};
global.document={ get cookie(){return cookie}, set cookie(v){cookie=v} };
global.window={dispatchEvent(){}};
const react = require('react');
Object.assign(stubs,{
  'server-only':{}, react:{...react, useState:x=>[typeof x==='function'?x():x,()=>{}],useRef:()=>({current:field}),useEffect(){},useSyncExternalStore:(_,read)=>read()},
  'next/link':'Link','next/headers':{cookies:async()=>({get:k=>k==='nf_sf'?{value:cookie}:undefined})},
  'next/navigation':{useRouter:()=>({push:url=>{action=url},replace:url=>{action=url}}),usePathname:()=>'/search',useSearchParams:()=>query,redirect:url=>{throw Error('redirect '+url)}},
  './I18n':{useT:()=>s=>s},'@/app/social/actions':{},'@/app/messages/actions':{},'@/lib/demo-view':{showDemo:async()=>false},'@/lib/auth':{getMe:async()=>null},'@/lib/supabase/config':{isLive:()=>false},
  '@/lib/supabase/server':{},'@/lib/i18n':{getLang:async()=>'en'},'@/lib/loc':{getLoc:async()=>({text:'',city:null,pt:null})},
  '@/lib/notes-off':{},'@/lib/vision':{visionEnabled:()=>false},'@/lib/ask-reach':{askReaches:async()=>false},
  '@/lib/names-index':{findByName:async()=>names},'@/lib/list-saves':{listSaves:async()=>saves,myBlocked:async()=>blocked},
  '@/lib/own-pros':{ownPros:async()=>own},'@/lib/ask-who':{canAsk:()=>true,askJob:()=>null},
});
const db={resolveHandle:async slug=>slug,getPro:async slug=>pros.find(p=>p.slug===slug),listPros:async o=>{return pros.filter(p=>(!o.online||p.online)&&(!o.trade||p.trade===o.trade)&&(!o.serviceId||p.services.some(x=>x.id===o.serviceId))).slice(0,200)},withBusy:async ps=>ps,companyScores:async()=>new Map(),openSlots:()=>[]};
stubs['./data']=stubs['@/lib/data']=db;
const proCard={default:'ProCard',__esModule:true,atLeast:(_,v)=>v,jobPrice:()=>150,lowestOffer:()=>null,proPrice:()=>150};
const Controls=load(resolve('components/SearchControls.tsx')).default, Toggle=load(resolve('components/CompareToggle.tsx')).default;
const Compare=load(resolve('app/compare/page.tsx')).default;
const Search=load(resolve('app/search/page.tsx')).default;
const walk=x=>Array.isArray(x)?x.flatMap(walk):react.isValidElement(x)?[x,...walk(x.props.children),...walk(x.props.extra)]:[];
const find=(x,t)=>walk(x).filter(y=>y.type===t);
const render=async sp=>{query=new URLSearchParams(sp);return await Search({searchParams:Promise.resolve(sp)})};
const controls=x=>Controls(find(x,Controls)[0].props);
const pro=i=>({id:'p'+i,slug:'demo-'+i,name:'Demo '+i,accepting:true,trade:'plumbing',online:false,area:'',languages:[],services:[{id:'faucet-replacement',price:150}],verified:{},checkedAt:{},availability:[],photos:[],jobs:0,reviewCount:0,rating:null});
let pass=0,fail=0;
async function test(name,f){try{await f();pass++;console.log('PASS '+name)}catch(e){fail++;console.log('FAIL '+name, e.message.slice(0,200));if(e.name!=='AssertionError')console.log(e.stack)}}
(async()=>{
  pros=[pro(1),pro(2)];
  const panel=controls(await render({trade:'plumbing',new:'1',f:'id',sort:'soon'}));
  const form=find(panel,'form').find(x=>x.props.className.includes('where1'));
  await test('Phone location form before hydration keeps trade, filters and uses Nearest',()=>{
    const params=Object.fromEntries(find(form,'input').map(x=>[x.props.name,x.props.value]));
    assert.equal(params.trade,'plumbing');assert.equal(params.f,'id');assert.equal(params.sort,'near');
  });
  await test('Phone location submit uses Nearest and the typed city',()=>{
    form.props.onSubmit({preventDefault(){}});const p=new URL(action,'https://demo.invalid').searchParams;
    assert.equal(p.get('loc'),'Belmont');assert.equal(p.get('sort'),'near');
  });
  await test('Today survives a trade redirect with a second filter',async()=>{
    const x=await render({trade:'plumbing',today:'1',f:'lic'}); const f=find(x,Controls)[0].props.filters;
    assert.ok(f.includes('today')&&f.includes('lic'));
  });
  await test('Explicit Tomorrow overrides Today',async()=>{
    assert.deepEqual(find(await render({trade:'plumbing',today:'1',f:'tomorrow,id'}),Controls)[0].props.filters,['tomorrow','id']);
  });
  await test('Cookie from older browser does not restore day, price or company',async()=>{
    cookie=encodeURIComponent('f=weekend,lic,co&max=200');const x=await render({svc:'faucet-replacement'});cookie='';
    const props=find(x,Controls)[0].props;assert.equal(props.max,'');assert.deepEqual(props.filters,['lic']);
  });
  await test('Online search finds an online pro after 200 offline profiles',async()=>{
    pros=Array.from({length:201},(_,i)=>({...pro(i), online:i===200}));const x=await render({trade:'plumbing',online:'1'});
    assert.deepEqual(find(x,'ProCard').map(c=>c.props.pro.slug),['demo-200']);
  });
  await test('One visible independent pro can join a comparison from another list',async()=>{
    pros=[pro(1)];const x=await render({trade:'plumbing',new:'1'});assert.equal(find(x,Toggle).length,1);
  });
  await test('A pro found by name is available for comparison',async()=>{
    pros=[pro(3)];names=[{id:'p3',name:'Demo 3',kind:'pro',fit:4,slug:'demo-3'}];
    const x=await render({q:'Demo 3'});assert.equal(find(x,Toggle).length,1);
    assert.equal(find(x,load(resolve('components/CompareToggle.tsx')).CompareBar).length,1);
  });
  await test('A blocked name search keeps the explanation and hides booking and comparison controls',async()=>{
    blocked.add('p3');saves.set('p3','hidden');
    const x=await render({q:'Demo 3'});
    assert.equal(find(x,'ProCard')[0].props.showNext,false);assert.equal(find(x,Toggle).length,0);
    assert.ok(find(x,'Link').some(c=>c.props.href==='/account/contact#blocked'));
  });
  await test('Old comparison link removes hidden, blocked and closed profiles',async()=>{
    pros=[pro(3),pro(4),{...pro(5),closed:true}];saves.set('p4','hidden');
    const x=await Compare({searchParams:Promise.resolve({p:'demo-3,demo-4,demo-5'})});
    const gone=load(resolve('components/CompareToggle.tsx')).CompareGone;
    assert.deepEqual(find(x,gone)[0].props.slugs,['demo-3','demo-4','demo-5']);assert.equal(find(x,'table').length,0);
  });
  names=[];saves.clear();blocked.clear();
  await test('Online includes an exact match by a custom job',async()=>{
    pros=[];own=[{p:{...pro(4),online:true},job:{name:'Chimney cleaning',price:90}}];
    const x=await render({q:'Chimney cleaning',online:'1'});assert.equal(find(x,'ProCard').length,1);
    assert.ok(find(x,'Link').some(c=>c.props.href?.startsWith('/search?')&&!c.props.href.includes('online=')&&c.props.className?.includes('is-on')));
  });
  await test('Only matching custom jobs matter when their pros are offline',async()=>{
    pros=[{...pro(7),online:true}];own=[{p:pro(5),job:{name:'Chimney cleaning',price:100}}];
    const x=await render({q:'Chimney cleaning',online:'1'});
    assert.equal(find(x,'ProCard').length,0);
    assert.ok(find(x,'Link').some(c=>c.props.href?.includes('q=Chimney+cleaning')&&!c.props.href.includes('online=')));
  });
  await test('The exact job includes a pro of a different trade who explicitly lists that job',async()=>{
    pros=[{...pro(7),trade:'handyman'}];own=[];
    const x=await render({svc:'faucet-replacement',new:'1'});
    assert.equal(find(x,'ProCard').length,1);
  });
  await test('Switching days leaves explicit weekend available',async()=>{
    pros=[pro(1)];own=[];
    assert.deepEqual(find(await render({trade:'plumbing',f:'weekend,id'}),Controls)[0].props.filters,['weekend','id']);
  });
  await test('Sorted mixed list can show all 201 matches',async()=>{
    pros=Array.from({length:200},(_,i)=>pro(i));own=[{p:pro(201),job:{name:'Faucet swap',price:75}}];
    const x=await render({svc:'faucet-replacement',sort:'price',n:'220'});assert.equal(find(x,'ProCard').length,201);
    assert.equal(find(x,'Link').filter(c=>c.props.className?.includes('more-lines')).length,0);
  });
  await test('A second tab selection survives the first tab clicking a checkbox',()=>{
    const check=slug=>find(Toggle({slug,name:slug}),'input')[0];
    const a=check('demo-a');stored=JSON.stringify([{slug:'demo-b',name:'demo-b'}]);a.props.onChange();
    assert.deepEqual(JSON.parse(stored).map(x=>x.slug).sort(),['demo-a','demo-b']);
  });
  await test('Race with a full comparison keeps the first three picks',()=>{
    const a=find(Toggle({slug:'demo-z',name:'demo-z'}),'input')[0];
    const before=['demo-e','demo-f','demo-g'].map(slug=>({slug,name:slug}));stored=JSON.stringify(before);a.props.onChange();
    assert.deepEqual(JSON.parse(stored),before);
  });
  console.log(pass+' passed, '+fail+' failed');process.exitCode=fail?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
