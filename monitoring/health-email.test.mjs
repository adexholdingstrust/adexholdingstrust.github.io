import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyPrincipal} from '../hoa-monitor-worker/monthly-principal.js';
test('Monthly system health appears in HTML and text without changing recipients or emitting another message',async()=>{
 const now=new Date(), db={prepare:()=>({all:async()=>({results:[{k:'system:quota',val:JSON.stringify({at:+now,day:now.toISOString().slice(0,10),kvWrites:921,d1Writes:55})}]}),first:async()=>({verified_at:+now})})};
 const env={HOA_MONITOR_KV:{get:async k=>['monitor:acquisition:v1','monitor:loan-baseline:v1'].includes(k)?{}:null},ADEX_DATA:db};
 let sent=0;
 await monthlyPrincipal(env,new Date('2027-01-15T14:15:00Z'),async(_,key,msg)=>{
  assert.equal(key,'loan-report:2027-01');
  for(const body of [msg.text,msg.html])for(const label of ['System health','Critical','921','D1 rows written','Last verified D1 copy','admin.html#system-health'])assert.ok(body.includes(label),label);
  sent++;
 });
 assert.equal(sent,1);
});