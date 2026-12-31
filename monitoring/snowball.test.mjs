import test from 'node:test';
import assert from 'node:assert/strict';
import './snowball.js';
import {scheduledLoan} from './scheduled-loan.mjs';
const today='2030-03-15';
const loan={snowball:true,asOf:'2030-02-28',monthly:20,fee:3,taxIncluded:1,apr:0,principal:38,snowballExtra:8};
const a=scheduledLoan(loan,today);
const b=scheduledLoan({...loan,principal:100,paymentDay:19,target:'2030-04'},today);
test('reserve upcoming payments and roll unused funds after fees',()=>{
 const s=adexSnowball({a,b},today);
 assert.equal(s.balance,12100);
 assert.deepEqual(s.months[0].allocations,{a:800});
 assert.deepEqual(s.months[1].allocations,{b:1200});
 assert.deepEqual(s.months[2].allocations,{b:2700});
 assert.equal(s.loans[1].gap,5400);
 assert.equal(s.months.at(-1).balance,0);
 assert.equal(a.principal,21);
});
test('priority, recorded extras and reversals',()=>{
 const x={...a,principal:19,extras:[{date:today,cents:200}]};
 assert.deepEqual(adexSnowball({a:x,b},today,8,'b').months[0].allocations,{b:600});
 x.extras[0].reversedAt=today;
 assert.deepEqual(adexSnowball({a:x,b},today).months[0].allocations,{a:800});
});