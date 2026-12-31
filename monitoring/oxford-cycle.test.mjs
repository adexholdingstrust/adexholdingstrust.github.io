import test from 'node:test';
import assert from 'node:assert/strict';
import {lcmSnapshot} from './hoa-ledger.js';
import {validateSnapshot,evaluateSnapshot} from '../hoa-monitor-worker/snapshots.js';
import {hoaEmail} from '../hoa-monitor-worker/hoa-email.js';
test('Oxford reconciles split payments once across year-end without asserting allocation',()=>{
 const now=new Date('2026-12-27T16:00:00Z');
 const rows=[['12/01/2026','Assessment','100',''],['01/01/2027','Assessment','110',''],['12/03/2026','Paylease 1','','50'],['12/03/2026','Paylease 1','','50'],['12/13/2026','Paylease 2','','55']];
 const check=(r,b)=>{
 const s=validateSnapshot(lcmSnapshot(r,now,b),[],now);
 const result=evaluateSnapshot(s,now);
 assert.equal(result.paymentConfirmed,false);
 return hoaEmail(s,result,null).text;
 };
 assert.match(check(rows,105),/reconcile to the portal balance/);
 assert.doesNotMatch(check(rows,109),/reconcile to the portal balance/);
 assert.doesNotMatch(check([...rows,['12/15/2026','Reversal','50','']],105),/reconcile to the portal balance/);
});