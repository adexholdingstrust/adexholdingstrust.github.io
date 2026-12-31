import {adexJourneys} from './journeys.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('New and returning visits, cumulative samples, idle boundary, retry and deduplication',async()=>{
 const data=new Map(), sent=[], service=adexJourneys(), kv={
 async put(name,value,{metadata}){data.set(name,{name,value,metadata})},
 async list({prefix}){return {keys:[...data.values()].filter(x=>x.name.startsWith(prefix)),list_complete:true}},
 async get(key,type){const v=data.get(key)?.value;return v&&type==='json'?JSON.parse(v):v},
 async delete(key){data.delete(key)}};
 const j={id:crypto.randomUUID(),session:crypto.randomUUID(),token:crypto.randomUUID(),source:'google.com'};
 const r=new Request('https://adexholdings.com/api/track-public',{headers:{Origin:'https://adexholdings.com'}});
 const add=t=>service.record(kv,r,j,{}, {subject:'Land viewed | Pahrump | Adex'},t);
 const send=m=>sent.push(m);
 await add(10000);
 for(const ms of [10000,20000])await service.record(kv,r,{...j,ms},null,null,10000+ms);
 j.token=crypto.randomUUID();await add(60000);
 assert.equal((await service.report(kv)).visits[0].total,20000);
 assert.equal(await service.sweep(kv,send,1859999),0);
 await assert.rejects(service.sweep(kv,async()=>{throw Error('retry')},1860000));
 await service.sweep(kv,send,1860000);await service.sweep(kv,send,1860100);
 assert.equal(sent.length,1);assert.match(sent[0].text,/New/);
 j.session=crypto.randomUUID();await add(2000000);
 await service.sweep(kv,send,3800000);assert.match(sent[1].text,/Returning/);
 assert.equal((await service.report(kv)).visits.length,2);
});

test('Visitor token and campaign appear only with valid, limited input',async()=>{
 const {adexNotice}=await import('./public-activity.mjs');
 const journey={id:'12345678-1234-4123-8123-123456789abc',source:'AdexCheck / verification'};
 const email=source=>adexNotice({eventType:'page_view',path:'/',journey:{...journey,source}},{},{}).text;
 assert.match(email(journey.source),/ADEX-12345678/);
 assert.match(email(journey.source),/AdexCheck/);
 assert.doesNotMatch(email('<script>'),/<script>/);
});
