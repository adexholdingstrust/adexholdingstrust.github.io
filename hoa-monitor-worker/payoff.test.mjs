import {payoffMonth} from './lancaster.js';
import test from 'node:test';
import assert from 'node:assert/strict';
test('Payoff uses dated principal, fees and APR, never guesses missing rates',()=>{
 const p={principal:1200,monthly:105,fee:5,apr:0,asOf:'2026-12-31'};
 assert.equal(payoffMonth(p),'2027-12');
 assert.equal(payoffMonth({...p,apr:6}),'2028-01');
 assert.equal(payoffMonth({...p,apr:null}),null);
 assert.equal(payoffMonth({...p,monthly:6,apr:10}),null);
 assert.equal(payoffMonth({...p,target:'2028-07'}),'2028-07');
 assert.equal(payoffMonth({...p,paidOn:'2026-11-01'}),'2026-11');
});