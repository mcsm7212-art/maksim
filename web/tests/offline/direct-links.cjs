// Run from web/ with node tests/offline/direct-links.cjs. No network or customer requests.
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const lang=async()=>'ru', dict=()=>x=>x;
const load=require('./render.cjs')({
 'server-only':{},'next/link':'a','next/navigation':{redirect(url){throw new Error(url)},notFound(){throw new Error('not-found')}},
 'next/headers':{cookies:async()=>({get:()=>({value:'94040'})})},
 '@/lib/i18n':{getLang:lang,getT:async()=>dict()},'@/lib/i18n-core':{makeT:dict},
 '@/lib/data':{getPro:async()=>null,getCompany:async()=>null},
},path=>/\/lib\/(loc|geo|areas|catalog|money|seo)$/.test(path)?undefined:{});
async function check(page,params,want){
 const component=load(resolve('app/'+page+'/page.tsx')).default;
 await assert.rejects(component({params:Promise.resolve(params), searchParams:Promise.resolve(params)}),e=>e.message===want, page+' should return '+want);
}
(async()=>{
 for(const path of ['book','callback']){
  await check(path,{},'/search');
  await check(path,{svc:'clogged-toilet',loc:'94566',notes:'private'},'/search?svc=clogged-toilet&loc=94566');
  await check(path,{svc:'unlisted',loc:'not a city'},'/search');
  await check(path,{pro:'does-not-exist'},'not-found');
 }
 await check('near/[city]',{city:'pleasanton'},'/search?loc=Pleasanton');
 await check('near/[city]',{city:'walnut-creek'},'/search?loc=Walnut%20Creek');
 await check('near/[city]',{city:'not-a-city'},'not-found');
 await check('near/[city]',{city:'los-angeles'},'not-found');
 console.log('PASS 12 direct links to cities, booking and callback selection');
})().catch(e=>{console.error(e);process.exitCode=1});
