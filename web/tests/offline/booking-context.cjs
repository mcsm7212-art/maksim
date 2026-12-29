// From web/ with jsdom on NODE_PATH. No accounts, network traffic, or real requests.
const {resolve} = require('node:path');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const win = new JSDOM('<div id="root"></div>', {url:'https://demo.invalid/book'}).window;
Object.assign(global, {window:win,document:win.document,IS_REACT_ACT_ENVIRONMENT:true});
for (const k of ['location','sessionStorage','localStorage','HTMLElement','HTMLInputElement','HTMLSelectElement','HTMLTextAreaElement','FormData','CustomEvent','Event']) global[k] = win[k];
global.fetch = async()=>{throw Error('Network off')};
const React = require('react'), {act} = React, {createRoot} = require('react-dom/client');
const pro = slug => ({slug,id:slug,name:'Demo '+slug,trade:'plumbing',accent:'#002233',license:'Demo',accepting:slug!=='paused',services:[{id:'faucet-replacement',price:150}],available:[],availability:[],languages:[],photos:[],rating:null,reviewCount:0,jobs:0,verified:{},checkedAt:{}});
const db = {getPro:async slug=>pro(slug),getCompany:async slug=>pro(slug),resolveHandle:async s=>s,listPros:async()=>[],openSlots:()=>[],dayViews:()=>[]};
const stub = {
 'server-only':{}, 'next/link':'a', 'next/navigation':{useRouter:()=>({})},
 'next/headers':{cookies:async()=>({get:k=>k==='nf_loc'?{value:'94040'}:undefined})},
 '@/lib/data':db,'./data':db,'@/lib/supabase/config':{isLive:()=>false},'@/lib/supabase/client':{},'@/lib/supabase/server':{},
 '@/lib/auth':{getMe:async()=>null},'@/lib/i18n':{getLang:async()=>'en'},'@/components/I18n':{useT:()=>s=>s,useLang:()=>'en'},
 '@/lib/social':{},'@/lib/office':{},'@/lib/list-saves':{listSaves:async()=>new Map()},'@/lib/demo-view':{showDemo:async()=>false},
 '@/lib/ask-who':{canAsk:()=>true},'@/app/messages/actions':{},'./actions':{createBooking:async()=>{throw Error('Sending disabled')}},
 '@/components/ProCard':{priceFor:()=>150,atLeast:(_,v)=>v,jobPrice:()=>150,proPrice:()=>150,mayTake:()=>true,ownOffered:()=>[]},
};
const load = require('./render.cjs')(stub,(path)=>path.includes('/components/') ? ()=>null : undefined);
const Book = load(resolve('app/book/page.tsx')).default;
const Form = load(resolve('app/book/BookForm.tsx')).default;
const Compare = load(resolve('app/compare/page.tsx')).default;
const walk = x => Array.isArray(x)?x.flatMap(walk):React.isValidElement(x)?[x,...walk(x.props.children)]:[];
const links = x => walk(x).filter(e=>e.type==='a').map(e=>new URL(e.props.href,win.location.href));
const job = {svc:'faucet-replacement',loc:'94566'};
const booking = sp=>Book({searchParams:Promise.resolve(sp)});
const root = createRoot(document.getElementById('root'));
const company = async day=>{
 const tree=await booking({...job,company:'office',day});
 const form=walk(tree).find(n=>n.type===Form);
 await act(async()=>root.render(form));
};
const checked = ()=>document.querySelector('input[name="day"]:checked')?.value;
(async()=>{
 await company('week');
 await act(async()=>document.querySelector('input[name="day"][value="tomorrow"]').click());
 await act(async()=>document.querySelector('input[name="day"][value="week"]').click());
 await company('tomorrow');
 assert.equal(checked(),'tomorrow','An older draft must not replace the new company day.');
 await act(async()=>document.querySelector('input[name="day"][value="week"]').click());
 await act(async()=>root.render(null));
 await company('tomorrow');
 assert.equal(checked(),'week','A correction under the same link should survive reload.');
 await act(async()=>root.unmount());
 console.log('PASS company day precedence and same-link correction');
 const card = await booking({...job,pro:'demo-a',from:'12345678-1234-1234-1234-123456789012',t:'2040-01-01T00:00:00Z'});
 const profile=links(card).find(u=>u.pathname==='/pro/demo-a');
 assert.deepEqual(Object.fromEntries(profile.searchParams),job,'Profile carries only catalog service and resolved ZIP.');
 const paused=links(await booking({...job,pro:'paused'}));
 assert.ok(paused.some(u=>u.pathname==='/search'));
 assert.ok(paused.some(u=>u.pathname==='/book'&&u.searchParams.has('estimate')));
 for(const u of paused)assert.equal(u.searchParams.get('loc'),'94566',u.href);
 const city=links(await booking({...job,pro:'demo-a',loc:'San Jose'})).find(u=>u.pathname==='/pro/demo-a');
 assert.equal(city.searchParams.get('loc'),'San Jose');
 const cmp = links(await Compare({searchParams:Promise.resolve({...job,p:'demo-a,demo-b'})}));
 for(const path of ['/compare','/pro/demo-a','/book','/ask'])assert.ok(cmp.some(u=>u.pathname===path),path);
 for(const u of cmp.filter(x=>!x.pathname.endsWith('/jobs')))assert.equal(u.searchParams.get('loc'),'94566',u.href);
 console.log('PASS booking to profile, new city, different tab ZIP, paused professional, comparisons');
 win.close();
})().catch(e=>{console.error(e);process.exitCode=1});
