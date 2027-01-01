import {acquisitionRequest} from './acquisition.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
test('Private parcel milestones reject invalid requests, preserve other parcel, and support corrections',async()=>{
 const id='lancaster-ca-210',second='lancaster-ca-253';
 const db=new Map([['monitor:acquisition:v1',{[id]:{payer:'seller'},[second]:{payer:'seller'}}]]);
 const kv={get:async k=>db.get(k),put:async(k,v)=>db.set(k,JSON.parse(v))};
 const url='https://adexholdings.com/api/finance-api/financials?view=acquisition';
 const read=async()=>await (await acquisitionRequest(new Request(url),kv)).json();
 const initial={id,revision:'initial',paidOn:'2020-01-01',deedOn:null,taxOn:null};
 const save=(patch={},Origin='https://adexholdings.com')=>acquisitionRequest(new Request(url,{method:'POST',headers:{Origin,'Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify({...initial,...patch})}),kv);
 assert.equal((await save({},'https://example.org')).status,403);
 assert.equal((await save({id:'other'})).status,400);
 assert.equal((await save({paidOn:'2099-01-01'})).status,422);
 assert.equal((await save({paidOn:null,taxOn:'2020-01-01'})).status,422);
 assert.equal(Object.keys(await read()).length,16);
 assert.equal((await save({id:'co-condo',principal:-1})).status,422);
 assert.equal((await save({id:'co-condo',principal:100})).status,422);
 const home=await (await save({id:'co-condo',paidOn:null,taxOn:'2021-01-01',paused:true,principal:200,asOf:'2021-02-01',monthly:20,apr:3.5})).json();
 assert.equal(home.payer,'owner');
 assert.equal((await read())['co-condo'].principal,200);
 const paid=await (await save()).json();
 assert.equal(paid.payer,'seller');
 assert.equal((await save()).status,409);
 const full=await (await save({revision:paid.revision,deedOn:'2020-01-04',taxOn:'2020-01-02'})).json();
 assert.equal(full.payer,'owner');
 assert.equal((await read())[second].paidOn,null);
 assert.equal((await read())[id].deedOn,'2020-01-04');
 assert.equal((await save({revision:full.revision})).status,200);
 assert.equal((await read())[id].payer,'seller');
});
test('Additional principal uses cents, survives ordinary edits, and supports audited reversal',async()=>{
 const id='lancaster-ca-210',second='lancaster-ca-253';
 const db=new Map([['monitor:acquisition:v1',{[id]:{payer:'seller'},[second]:{payer:'seller'}}]]);
 const kv={get:async k=>db.get(k),put:async(k,v)=>db.set(k,JSON.parse(v))};
 const url='https://adexholdings.com/api/finance-api/financials?view=acquisition';
 const read=async()=>await (await acquisitionRequest(new Request(url),kv)).json();
 const initial={id,revision:'initial',paidOn:'2020-01-01',deedOn:null,taxOn:null};
 const save=(patch={},Origin='https://adexholdings.com')=>acquisitionRequest(new Request(url,{method:'POST',headers:{Origin,'Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify({...initial,...patch})}),kv);

 const funded=await (await save({paidOn:null,paused:true,principal:110.21,asOf:'2021-01-01',monthly:10,apr:0})).json();
 const payment={revision:funded.revision,action:'extra',date:'2021-01-02',amount:10.20};
 for(const amount of [0,-1,0.001,111,'10'])assert.equal((await save({...payment,amount})).status,422);
 for(const date of ['2020-01-01','2099-12-01',null])assert.equal((await save({...payment,date})).status,422);
 const one=await (await save(payment)).json();
 assert.equal(one.principal,100.01);
 assert.equal(one.paidOn,null);
 assert.equal((await save(payment)).status,409);
 assert.equal((await save({...payment,revision:one.revision})).status,409);
 const edited=await (await save({revision:one.revision,paidOn:null,monthly:20})).json();
 assert.equal(edited.extras.length,1);
 const zero=await (await save({...payment,amount:100.01,revision:edited.revision})).json();
 assert.equal(zero.principal,0);assert.equal(zero.paidOn,null);
 const reverse={action:'reverse',revision:zero.revision};
 assert.equal((await save({...reverse,entry:one.revision})).status,409);
 const back=await (await save({...reverse,entry:zero.revision})).json();
 assert.equal(back.principal,100.01);assert.ok(back.extras[1].reversedAt);
 assert.equal((await read())[second].principal,undefined);
});
import {scheduledLoan} from './scheduled-loan.mjs';
test('Monthly estimates catch up once, allocate cents and stop at zero',()=>{
 const loan={principal:205.03,monthly:105,fee:5,apr:0,asOf:'2026-12-28'};
 const a=scheduledLoan(loan,'2027-01-14');
 assert.equal(a.principal,205.03);assert.equal(a.nextDue,'2027-01-15');
 const b=scheduledLoan(a,'2027-01-15');
 assert.equal(b.principal,105.03);
 assert.deepEqual(scheduledLoan(b,'2027-01-15'),b);
 const c=scheduledLoan(loan,'2027-05-01');
 assert.equal(c.principal,0);assert.equal(c.regular.length,3);
 assert.equal(c.regular[2].principal,503);assert.equal(c.nextDue,null);
 assert.equal(c.paidOn,undefined);
 const early=scheduledLoan({...a,principal:200,asOf:'2027-01-10'},'2027-01-15');
 assert.equal(early.principal,100);
 assert.equal(scheduledLoan({...b,principal:100,asOf:'2027-01-25'},'2027-02-14').principal,100);
});
test('Interest and fee deductions, pauses, missing terms, short months and payoff',()=>{
 const loan={principal:1000,monthly:120,fee:10,apr:12,asOf:'2027-01-18'};
 const r=scheduledLoan(loan,'2027-02-15');
 assert.equal(r.regular[0].interest,1000);assert.equal(r.principal,900);
 for(const patch of [{paused:true},{apr:null},{monthly:null},{paidOn:'2027-02-01'},{monthly:20}])
  assert.equal(scheduledLoan({...loan,...patch},'2027-03-15').regular.length,0);
 assert.equal(scheduledLoan({...loan,paymentDay:31},'2027-02-15').nextDue,'2027-02-28');
});

test('zero balance payoff remains after reload without requiring a separate balance date',async()=>{
 const db=new Map([['monitor:acquisition:v1',{'lancaster-ca-210':{payer:'seller'},'lancaster-ca-253':{payer:'seller'}}]]);
 const kv={get:async k=>db.get(k),put:async(k,v)=>db.set(k,JSON.parse(v))};
 const url='https://adexholdings.com/api/finance-api/financials?view=acquisition';
 const id='elko-nv-10a-1',paidOn='2020-03-02';
 const res=await acquisitionRequest(new Request(url,{method:'POST',headers:{Origin:'https://adexholdings.com','Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify({id,paidOn,principal:0,revision:'initial',deedOn:null,taxOn:null})}),kv);
 assert.equal(res.status,200);
 const loan=(await (await acquisitionRequest(new Request(url),kv)).json())[id];
 assert.equal(loan.paidOn,paidOn);
 assert.equal(loan.asOf,paidOn);
 assert.equal(loan.nextDue,null);
});
test('fixed principal and second biweekly debit',async()=>{
 const {scheduledLoan}=await import('./scheduled-loan.mjs');
 const base={principal:1000,apr:12,monthly:60,asOf:'2029-12-31'};
 const a=scheduledLoan({...base,fixedPrincipal:50},'2030-02-28');
 assert.equal(a.principal,900);
 assert.equal(a.regular[1].interest,950);
 const b=scheduledLoan({...base,biweekly:30,anchor:'2030-01-01'},'2030-01-31');
 assert.equal(b.regular.length,1);
 assert.equal(b.regular[0].date,'2030-01-15');
 assert.equal(b.nextDue,'2030-02-26');
});
test('each catalog entry persists loan edits, principal, reversal and independent deed status',async()=>{
 const db=new Map([['monitor:acquisition:v1',{'lancaster-ca-210':{payer:'seller'},'lancaster-ca-253':{payer:'seller'}}]]);
 const kv={get:async k=>db.get(k),put:async(k,v)=>db.set(k,JSON.parse(v))};
 const url='https://adexholdings.com/api/finance-api/financials?view=acquisition';
 const read=async()=>await (await acquisitionRequest(new Request(url),kv)).json();
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
 const all=await read();
 assert.equal(Object.keys(all).length,16);
 for(const id of Object.keys(all)){
  const write=async fields=>{
   const revision=(await read())[id].revision;
   const res=await acquisitionRequest(new Request(url,{method:'POST',headers:{Origin:'https://adexholdings.com','Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify({id,revision,...fields})}),kv);
   assert.equal(res.status,200,id);
   const saved=await res.json(),stored=(await read())[id];
   assert.equal(stored.revision,saved.revision);
   return stored;
  };
  const form={paidOn:null,deedOn:null,taxOn:null,holder:'financier',principal:100,monthly:10,apr:0,asOf:today,paymentDay:30};
  form.manualValue=243.58;form.valueDate=today;
  assert.equal((await write(form)).paymentDay,30);
  const paid=await write({action:'extra',date:today,amount:2.25});
  assert.equal(paid.principal,97.75);
  assert.equal(paid.manualValue,243.58);
  assert.equal((await write({action:'reverse',entry:paid.extras[0].id})).principal,100);
  const final=await write({...form,paidOn:today,holder:'trust'});
  assert.equal(final.holder,'trust');
  assert.equal(final.deedOn,null);
  assert.equal(final.nextDue,null);
 }
});