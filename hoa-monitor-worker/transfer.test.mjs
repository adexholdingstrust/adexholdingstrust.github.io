import test from 'node:test';
import assert from 'node:assert/strict';
import {acquisitionPlans,transferReview,billNotice} from './lancaster.js';
test('Transferred parcels receive owner notices and only outstanding milestone reminders',async()=>{
 const id='lancaster-ca-210',state={paidOn:'2025-01-01',taxOn:'2025-02-01'};
 const env={HOA_MONITOR_KV:{get:async key=>key.includes('milestones')?state:{[id]:{payer:'seller',number:1,target:'2025-01'}}}};
 const plan=(await acquisitionPlans(env))[id];
 assert.equal(plan.payer,'owner');
 assert.match(transferReview(plan,new Date()).text,/deed recording/);
 assert.equal(transferReview({...plan,deedOn:'2025-03-01'},new Date()),null);
 const notice=billNotice({propertyId:id,installments:[],taxYear:'2025/2026',verifiedOn:'2025-10-01'},true);
 assert.doesNotMatch(notice.text,/seller/i);
});