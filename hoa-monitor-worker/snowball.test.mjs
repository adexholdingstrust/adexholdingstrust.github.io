import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyPrincipal} from './monthly-principal.js';
test('email separates upcoming autopay, scheduled principal and proposed extra',async()=>{
 const base={principal:100,monthly:20,fee:3,taxIncluded:1,apr:0,asOf:'2030-02-28',snowball:true,snowballExtra:8};
 const db={'monitor:loan-baseline:v1':{
  'apache-az-464':base,
  'pahrump-nv-232':{...base,principal:200,paymentDay:19,autopay:true}
 },'monitor:acquisition:v1':{}};
 const msg=await monthlyPrincipal({HOA_MONITOR_KV:{get:async k=>db[k]}},new Date('2030-03-15T16:00Z'),async(_,key,msg)=>msg);
 assert.ok(msg.text.includes('USD · Outstanding $283.00'));
 assert.ok(msg.html.includes('Additional principal suggested for Apache County · $8.00'));
 assert.ok(msg.text.includes('Upcoming 2030-03-19 · Pahrump · $20.00 autopay'));
 assert.ok(msg.text.includes('Pahrump | Principal $0.00 | Balance $200.00'));
});