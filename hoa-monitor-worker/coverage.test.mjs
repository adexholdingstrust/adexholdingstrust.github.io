import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyPrincipal} from './monthly-principal.js';
import {syncCoverage} from '../monitoring/coverage-sync.mjs';
const id='co-condo',date='2030-01-15';
const loan={monthly:55,fee:5,principal:100,apr:0,nextMonth:'2030-02',asOf:date};
const input={[id]:{rent:50,hoa:5,tax:1200,maintenance:1,managementFee:1}};
const calc=(p,f=input,u='USD')=>globalThis.adexCoverage(p,f,date,u);
test('only principal and interest end at payoff, escrow is counted once',()=>{
 const s=calc({[id]:loan});
 assert.equal(s.first,'2030-04');
 assert.equal(s.cost,6200);
 assert.equal(s.net,-1200);
 assert.equal(s.after,3800);
 assert.equal(calc({[id]:loan},{}).missing,1);
 assert.equal(calc({[id]:{...loan,paused:true}}).unavailable,true);
});
test('land budget includes rollover and preserves taxes',()=>{
 const land={...loan,snowball:true,snowballExtra:10,taxIncluded:2};
 const s=calc({[id]:{paidOn:date,fee:5},parcel:land});
 assert.equal(s.cost,7700);
 assert.equal(s.after,3600);
 assert.equal(s.first,'2030-04');
});
test('dates with preexisting deductions and fixed principal, currencies stay separate',()=>{
 const p={[id]:loan,'lagos-test':{...loan,annualRent:240,rentStart:'2029-01',fixedPrincipal:10,fee:0,apr:12}};
 assert.equal(calc(p).rent,5000);
 const s=calc(p,{},'NGN');
 assert.equal(s.rent,2000);assert.equal(s.loans,1100);assert.equal(s.first,'2030-02');
});
test('numeric snapshot feeds text and HTML on the 15th',async()=>{
 const now=new Date('2030-01-15T16:00:00Z');
 const plans=Object.fromEntries(['co-condo','co-townhouse','ca-sfh-fallbrook','pahrump-nv-232','apache-az-464','navajo-az-10','elko-nv-10a-1','elko-nv-10a-2','iron-ut-113','modena-ut-112','lancaster-ca-210','lancaster-ca-253','valencia-nm-rge-1','valencia-nm-rancho-215'].map(k=>[k,{paidOn:date}]));
 plans['co-townhouse'].portfolioIncome={name:'Teaching',netCents:1000,anchor:'2030-02-01'};
 const db={'monitor:loan-baseline:v1':plans,'monitor:acquisition:v1':{}};
 const kv={get:async k=>db[k],put:async(k,v)=>db[k]=JSON.parse(v)};
 await syncCoverage({ACQUISITION_STORE:kv,ADEX_KV:{get:async()=>({rent:100,contact:'private'})}},now.getTime());
 assert.ok(!JSON.stringify(db['monitor:coverage:v1']).includes('private'));
 const msg=await monthlyPrincipal({HOA_MONITOR_KV:kv},now,async(_,k,msg)=>msg);
 for(const body of [msg.text,msg.html]){
  assert.ok(body.includes('Financial independence'));
  assert.ok(body.includes('Compliance and risk')&&body.includes('admin.html#compliance'));
  assert.ok(body.includes('Rent $300.00'));
  assert.ok(body.includes('Feb 2030'));
  assert.ok(body.includes('Teaching'));
  assert.ok(body.includes('2 expected checks on 1 and 15'));
  assert.ok(body.includes('Rent plus pay $320.00'));
  assert.ok(body.includes('Full rental payments'));
 }
});
test('recurring reserves remain after payoff and can prevent coverage',()=>{
 const s=calc({[id]:{paidOn:date,fee:5,otherMonthly:40}});
 assert.equal(s.net,-200);
 assert.equal(s.first,null);
});

test('full rental payment reconciles 26 debits with escrow and land tax only once',()=>{
 const s=calc({[id]:{...loan,monthly:120,biweekly:60,principal:500},land:{...loan,taxIncluded:2}}, {...input,land:{tax:36}});
 assert.equal(s.escrow,500);
 assert.equal(s.loans+s.escrow,13000);
 assert.equal(s.operating-s.escrow,1000);
 assert.equal(s.land,5300);
 assert.equal(s.cost,19300);
 assert.ok(globalThis.adexCoverageLines(s,'USD').some(line=>line.includes('$130.00')&&line.includes('$5.00')));
});

test('owner preview highlights missing inputs without consuming scheduled delivery',async()=>{
 const db={'monitor:loan-baseline:v1':{},'monitor:acquisition:v1':{}};
 const env={HOA_MONITOR_KV:{get:async k=>db[k]}};
 const now=new Date('2030-01-09T16:00Z');
 const send=async(_,k,msg)=>msg;
 assert.equal(await monthlyPrincipal(env,now,send),undefined);
 const preview=await monthlyPrincipal(env,now,send,true);
 assert.match(preview.subject,/TEST/);
 for(const body of [preview.html,preview.text]){
  assert.match(body,/Review this month/);
  assert.match(body,/stale or missing/);
 }
});

test('biweekly support is separate from rent and counts calendar deposits',()=>{
 const src={netCents:1000,anchor:'2030-02-01',name:'Teaching'};
 const p={[id]:{...loan,principal:500,portfolioIncome:src}};
 const s=calc(p);
 assert.equal(s.net,-1200);
 assert.equal(s.support.net,800);
 assert.equal(s.support.first,'2030-02');
 assert.equal(s.support.average,2167);
 assert.equal(s.support.triple,'2030-03');
 assert.equal(adexCoverage(p,input,'2030-02-15','USD').support.amount,3000);
 assert.ok(adexCoverageLines(s,'USD').join(' ').includes('Teaching'));
 assert.equal(calc({'lagos-demo':p[id]},{'lagos-demo':{rent:5}},'NGN').support,null);
});