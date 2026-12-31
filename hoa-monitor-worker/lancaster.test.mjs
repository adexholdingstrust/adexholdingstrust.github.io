import test from 'node:test';
import assert from 'node:assert/strict';
import {billSchedule,billNotice} from './lancaster.js';
test('Both Lancaster bills are parcel and fiscal-year specific and never payment evidence',async()=>{
 for(const propertyId of ['lancaster-ca-210','lancaster-ca-253']){
  const b={propertyId,taxYear:'2026/2027',verifiedOn:'2026-10-23',annualAssessment:200,installments:[{amount:100,dueDate:'2026-11-01',delinquentAfter:'2026-12-10'},{amount:100,dueDate:'2027-02-01',delinquentAfter:'2027-04-10'}]};
  const env={HOA_MONITOR_KV:{get:async()=>b}};
  const now=new Date('2026-12-31T15:00:00Z');
  const r=await billSchedule(env,propertyId,now);
  assert.equal(r.next.dueDate,'2027-02-01');
  assert.match(billNotice(r).text,/unverified/);
  assert.equal(await billSchedule(env,propertyId,new Date('2027-07-02T12:00:00Z')),null);
  b.annualAssessment=199;assert.equal(await billSchedule(env,propertyId,now),null);
 }
});
import {transferReview} from './lancaster.js';
test('Estimated transfer prompts follow-up without changing the payer',()=>{
 const p={number:1,target:'2030-03',payer:'seller'};
 assert.equal(transferReview(p,new Date('2030-01-20T12:00Z')),null);
 assert.match(transferReview(p,new Date('2030-02-01T12:00Z')).subject,/Prepare/);
 assert.match(transferReview(p,new Date('2030-04-01T12:00Z')).subject,/Confirm/);
 assert.equal(p.payer,'seller');
});