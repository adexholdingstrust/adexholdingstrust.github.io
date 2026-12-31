import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyPrincipal} from './monthly-principal.js';
test('15th only, one delivery after retry with separate currencies, adjustments and balances',async()=>{
 const db=new Map([['monitor:acquisition:v1',{}],['monitor:loan-baseline:v1',{
 'co-condo':{principal:1000,asOf:'2026-12-31',monthly:110,apr:12,fee:5},
 'lagos-ibudo-wura-house63':{principal:5000,asOf:'2026-12-31',monthly:500,apr:0},
 'co-townhouse':{principal:100,monthly:10,apr:0,asOf:'2026-12-30',paidOn:'2027-01-03'}
 }],['monitor:milestones:co-condo',{principal:950,extras:[{cents:5000,recordedAt:'2027-01-08T10:00:00Z'},{cents:2500,recordedAt:'2027-01-02T00:00:00Z',reversedAt:'2027-01-03T00:00:00Z'}]}]]);
 const env={HOA_MONITOR_KV:{get:async k=>db.get(k)}};
 let calls=0;
 const run=date=>monthlyPrincipal(env,new Date(date),async(_,key,msg,now)=>{
  calls++;
  if(calls===1)throw Error('retry');
  assert.equal(key,'loan-report:2027-01');
  assert.ok(msg.text.includes('USD · Outstanding $854.50 · 2 of 14'));
  assert.ok(msg.text.includes('Oxford Place | Principal $145.50 | Balance $854.50'));
  assert.ok(msg.text.includes('4,500.00'));
  assert.ok(msg.text.includes('Principal Unknown'));
  assert.ok(msg.html.includes('Open Finance dashboard'));
  db.set('monitor:delivery:'+key,{status:'sent',updatedAt:now.toISOString()});
 });
 await run('2027-01-15T04:00:00Z');
 assert.equal(calls,0);
 await assert.rejects(run('2027-01-15T14:15:00Z'),/retry/);
 await run('2027-01-15T21:15:00Z');
 await run('2027-01-15T21:16:00Z');
 assert.equal(calls,2);
});