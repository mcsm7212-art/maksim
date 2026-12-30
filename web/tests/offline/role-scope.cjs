// Run in web/: node tests/offline/role-scope.cjs. Only simulated memberships, orders and threads.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const client = { id:'demo', pro:null, companies:[] };
const technician = { ...client, pro:{ id:'demo' }, companies:[{ id:'shop', role:'technician' }] };
const office = { ...client, companies:[{ id:'shop', role:'manager' }] };
const dual = { ...office, pro:{ id:'demo' } };
let me, pref;
const ids = [1,2,3,4].map(n => '00000000-0000-0000-0000-00000000000'+n);
const active = new Map();
const db = {
  from(table) {
    const query = {
      select(_, opts) { this.countOnly = opts?.head; return this; },
      eq(){return this;}, is(){return this;}, like(){return this;}, order(){return this;},
      or(scope) { this.scope=scope; return this; },
      in(key, group) {
        assert.equal(table, 'conversations'); assert.equal(key, 'id');
        const rows = active.get(this.scope);
        assert.ok(rows, this.scope);
        return Promise.resolve({data:group.filter(id=>rows.includes(id)).map(id=>({id}))});
      },
      range() { return Promise.resolve({ data:[...ids,ids[0]].map(id=>({link:'/messages/'+id})) }); },
      then(callback) { assert.equal(table, 'notifications'); return callback({count:5}); },
    };
    return query;
  }
};
const load = require('./render.cjs')({
  'server-only':{}, 'next/headers':{cookies:async()=>({get:()=>({value:pref})})},
  '@/lib/auth':{getMe:async()=>me}, './supabase/config':{isLive:()=>true}, './supabase/server':{supabaseServer:async()=>db},
  './job-name':{}, './office-day':{}, './time':{}, './order-filters':{}, './read':{extra:r=>r.data},
  './pro-today':{waitingChats:async()=>[{conversation_id:ids[1]},{conversation_id:'waiting'}]},
  'next/server':{NextResponse:{redirect:(url,status)=>{const res={url,status,cookies:{set:(k,v)=>{res[k]=v}}};return res;}}},
});
const {ownChats, ownOrders}=load(resolve('lib/order-count.ts'));
const {inboxBadge}=load(resolve('lib/unread.ts'));
const {navKind, otherRole}=load(resolve('lib/mode.ts'));
const {POST}=load(resolve('app/mode/route.ts'));
const switchTo = (to,back) => POST({url:'https://demo.invalid/mode',formData:async()=>new URLSearchParams({to,back:back||''})});
(async()=>{
  for(const [account,mode,expected] of [
    [null,'pro','guest'], [client,'pro','client'],[client,'company','client'],[technician,'company','pro'],
    [office,'pro','company'],[dual,'hire','client'],[dual,'company','company'],[dual,'pro','pro'],[dual,'work','company'],
  ]){
    me=account; pref=mode;
    assert.equal(await navKind(me), expected);
    for(const kind of ['pro','company','client']) assert.equal(await otherRole(kind), !!me && kind!==expected);
  }
  me=technician;
  assert.equal((await switchTo('company')).nf_mode,undefined);
  me=dual;
  assert.equal((await switchTo('pro')).url.pathname,'/account');
  assert.equal((await switchTo('company')).url.pathname,'/business');
  assert.equal((await switchTo('hire','/book?svc=toilet#day')).url.href,'https://demo.invalid/book?svc=toilet#day');
  assert.equal((await switchTo('hire','https://outside.invalid')).url.href,'https://demo.invalid/');
  assert.equal(ownOrders(dual,'client'),'client_id.eq.demo');
  assert.equal(ownOrders(dual,'pro'),'pro_id.eq.demo');
  assert.equal(ownOrders(dual,'company'),'company_id.in.(shop)');
  assert.match(ownChats(technician,'pro'),/and\(client_id.eq.demo,company_id.in.\(shop\)\)/);
  assert.match(ownChats(technician,'client'),/company_id.not.in.\(shop\)/);
  assert.match(ownChats(dual,'client'),/peer_id.eq.demo,.*between_pros.is.false/);
  assert.match(ownChats(dual,'pro'),/pro_id.eq.demo,.*between_pros.is.true/);
  assert.equal(ownChats(dual,'company'),'company_id.in.(shop)');
  active.set(ownChats(dual,'client'),[ids[0]]);
  active.set(ownChats(dual,'pro'),[ids[1],ids[3]]);
  active.set(ownChats(dual,'company'),[ids[2]]);
  assert.equal(await inboxBadge(dual,'client'),2);
  assert.equal(await inboxBadge(dual,'pro'),3);
  assert.equal(await inboxBadge(dual,'company'),1);
  console.log('PASS role selection, bookmark return, technician vs manager, orders, inbox and badge scope.');
})().catch(e=>{console.error(e);process.exitCode=1});
