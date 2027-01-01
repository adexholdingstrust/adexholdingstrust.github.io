import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyPrincipal} from './monthly-principal.js';
const p={principal:120,monthly:12,fee:2,biweekly:6,apr:12,nextMonth:'2030-01',asOf:'2029-12-31',paymentDay:23};
test('interest excludes escrow and future payments after payoff',()=>{
 const s=adexInterestSavings(p);
 assert.deepEqual(s,adexInterestSavings({...p,monthly:10,fee:0}));
 assert.equal(s.saved,s.base.interest-s.fast.interest);
 assert.ok(s.saved>0);
 assert.equal(adexInterestSavings({...p,apr:0}).saved,0);
 assert.equal(adexInterestSavings({...p,paidOn:'2029-12-12'}),null);
 assert.equal(adexInterestSavings({...p,paused:true}),null);
 assert.equal(adexInterestSavings({...p,biweekly:null}),null);
});
test('monthly summary combines two active mortgages in both formats',async()=>{
 const db={'monitor:acquisition:v1':{},'monitor:loan-baseline:v1':{'co-condo':p,'co-townhouse':p}};
 const msg=await monthlyPrincipal({HOA_MONITOR_KV:{get:async k=>db[k]}},new Date('2030-01-15T16:00Z'),async(_,key,msg)=>msg);
 for(const body of [msg.html,msg.text]){
  assert.ok(body.includes('Combined savings $'+(adexInterestSavings(p).saved*2/100).toFixed(2)));
  assert.ok(body.includes('Hoye Drive · $')&&body.includes('Oxford Place · $'));
 }
});