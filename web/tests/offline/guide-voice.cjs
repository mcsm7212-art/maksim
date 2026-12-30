// Run from web/. Exercise the actual client components without a microphone or a network.
const { resolve } = require('node:path'), fs = require('node:fs');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const win = new JSDOM('<main></main>',{url:'https://example.invalid/', pretendToBeVisual:true}).window;
for(const k of ['window','document','location','localStorage','sessionStorage','Event','CustomEvent','HTMLElement']) global[k]=win[k];
global.IS_REACT_ACT_ENVIRONMENT=true;
process.env.NEXT_PUBLIC_NF_GUIDE='1';
const React=require('react'),{act,createElement:h}=React;
const root=require('react-dom/client').createRoot(document.querySelector('main'));
const log=[];
let instance, running=0;
global.Audio=class {
  constructor(){instance=this}
  play(){assert.equal(running,0);this.paused=false;running++;log.push(this.src);this.onplaying?.();return Promise.resolve()}
  pause(){if(this.paused===false)running--;this.paused=true}
};
const load=require('./render.cjs')({});
const v=load(resolve('components/guide/voice.ts'));
const scripts=require('../../components/guide/recordings.json');
const {GuidePanel}=load(resolve('components/guide/GuidePanel.tsx'));
const {RoomCompanion}=load(resolve('components/guide/RoomCompanion.tsx'));
const {GuideReview}=load(resolve('components/guide/GuideReview.tsx'));
const click=selector=>act(async()=>{const target=document.querySelector(selector);assert.ok(target,selector);target.click()});
const settle=()=>act(async()=>await new Promise(r=>setTimeout(r,240)));
const render=what=>act(async()=>root.render(what));
const files=fs.readdirSync(resolve('public/guide/en'));
const names=[...Object.keys(v.lines),...Object.values(scripts)];
assert.equal(new Set(names).size,35);
assert.deepEqual(files.sort(), names.map(k=>k+'.mp3').sort());
for(const f of files){
 const n=fs.statSync(resolve('public/guide/en',f)).size;
 assert.ok(n>1000 && n<75000);
}
const en=id=>Object.keys(scripts).find(t=>scripts[t]===id);
const last=id=>assert.equal(log.at(-1),'/guide/en/'+id+'.mp3');
(async()=>{
 await render(h(RoomCompanion,{lang:'ru',stage:null,rooms:[],place:'95123',select:()=>()=>{}}));
 await settle();assert.equal(log.length,0);
 await click('.nf-voice-switch');await settle();last('hello');assert.equal(log.length,1);
 assert.ok(!document.getElementById('nf-nav-guide').hidden);
 assert.match(document.querySelector('a[href*="trade=all"]').href,/loc=95123/);
 await click('#nf-nav-guide button:nth-child(2)');await settle();last('problem');
 const review=()=>h(GuideReview,{svc:'water-heater-repair',houseKey:'garage.heater.little',lang:'es',inRoom:true});
 await render(review());await settle();last('heat');
 await click('.nf-guide-choices button:nth-child(3)');await settle();last('unsure');
 await click('.nf-guide-link');await click('.nf-guide-choices button');await settle();last('thanks');
 const panel=(spokenStep,preview)=>h(GuidePanel,{lang:'en',english:preview,spokenStep,autoSpeak:true,text:'never speak arbitrary page copy'});
 await render(panel(v.lines.pick,v.lines.pick));await settle();last('pick');
 const count=log.length;
 await render(panel(v.lines.pick,en('price')));await settle();assert.equal(log.length,count);
 for(const id of ['best','soon','price','near']) {
   await render(panel(en(id),en(id)));await settle();last(id);
 }
 await act(async()=>win.dispatchEvent(new win.Event('pagehide')));assert.ok(instance.paused);
 await click('.nf-voice-switch');assert.equal(v.englishOn(),false);
 const stopped=log.length;
 await render(panel(en('location'),en('location')));await settle();assert.equal(log.length,stopped);
 await click('.nf-voice-switch');last('location');
 await click('.nf-guide-tools > button');assert.equal(v.englishOn(),false);assert.ok(instance.paused);
 assert.ok(document.querySelector('.nf-guide-off'));
 await click('.nf-guide-off button');
 await click('.nf-voice-switch');
 await act(async()=>instance.onerror());assert.ok(document.querySelector('[role=status]'));
 await act(async()=>root.unmount());assert.equal(running,0);
 console.log('PASS 35 recordings, opt-in, EN over RU/ES, no overlapping steps, preview silence, change answer, sorting, mute, pagehide, audio failure');
})().catch(e=>{console.error(e);process.exitCode=1});
