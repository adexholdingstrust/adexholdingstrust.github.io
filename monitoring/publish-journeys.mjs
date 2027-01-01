import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='276eb073a86bf3a84a657014e36d456d09fc11b91bc6be41ff535dd7d4ac1f8a';
const hash=s=>createHash('sha256').update(s).digest('hex');
async function api(path,body,method) {
 const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
 if(body && !(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body)}
 const r=await fetch(root+path,{headers,method:method||(body?'POST':'GET'),body,redirect:'error'});
 if(path===''&&r.ok){const entry=(await r.formData()).get('worker.js');return typeof entry==='string'?entry:await entry.text()}
 const d=await r.json();
 if(!r.ok||!d.success)throw Error(path+' HTTP '+r.status+' '+d.errors?.map(e=>e.code).join(','));
 return d.result;
}
async function current(){
 const versions=(await api('/deployments')).deployments[0].versions;
 assert.equal(versions.length,1);
 return versions[0].version_id;
}
const previous=await current();
const src=await api('');

console.log('Worker digest',hash(src));
const schedules=async()=>{const d=await api('/schedules');return d.schedules||d};
const before=await schedules();
if(before.length && !before.every(x=>x.cron==='*/2 * * * *'))throw Error('Unexpected schedule');
assert.equal(hash(src),pin);
assert.ok(src.includes(adexJourneys.toString())&&src.includes(journeyCron.toString()));
assert.ok(before.some(s=>s.cron==='*/2 * * * *'));
const settings=await api('/settings');
for(const name of ['ADEX_KV','BREVO_API_KEY','ALERT_EMAIL'])assert.ok(settings.bindings.some(b=>b.name===name));
console.log('Verified deployed revision, summary bindings and schedule');

assert.ok(settings.bindings.some(b=>b.name==='INVESTOR_STORE'));

assert.ok(settings.bindings.some(b=>b.name==='ACQUISITION_STORE'));

const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
const base=root.split('/workers/scripts/')[0]+'/storage/kv/namespaces';
const ns=(await (await fetch(base+'?per_page=100',{headers})).json()).result.find(n=>n.title==='adex-hoa-monitor-dedicated-v1');
assert.ok(ns);
const kv=async (key,method='GET',body,query='')=>{
 const r=await fetch(base+'/'+ns.id+'/values/'+encodeURIComponent(key)+query,{method,body,headers,redirect:'error'});
 if(!r.ok){const err=await r.json().catch(()=>({}));throw Error('Storage '+r.status+' '+err.errors?.map(e=>e.code+' '+e.message?.slice(0,110)).join(','))}
 return r.text();
};
const temp='monitor:setup:snowball-v1';

// Use a short-lived import key.

import {privateDecrypt} from 'node:crypto';
const privateKey=await kv(temp);
const decoded=JSON.parse(Buffer.concat(["inW1aGDaX+DFpQTr/Tm9zzzGoZG8Q7RLpgJRs4ca7JDsMSM32PgL4lKbrS68GGgwxKxYTENYQKCsQKQO2DCr/bI5EN6fOnqdv2sEbn8CWY+TQe1raVnBvgQ0X2hDZr3KtUUIP1b1ldllSIrpeIJ5UDNvpGH57rKa8VPb8FkvbOV9/R/Wj13PAF36fYyjKhRbL0pYylS5QFzHsq9jnAaOXlf5zcfpRK+0zCPmF0fd4l7yzuucoKnvd+6esyf6XNmTCJZiFDsX3LPAlyB7b2pVWMbSLGn6w8w20P7aMTlrYvbkiYoJ2dvVPnoPsfMkE20XE1kuAlFna6IojoMh4yYLwow3RnG+hnNapdglxHlne50lLOy13ARoP92Q3PpUZruUrZ05/Z5N4KVAj6gVvqgkyTnS3M6+I7xZH2cRrDFzSQnetZSu9tdATKU/mOysq3lAgNdbvh/fizod2mTdprNtbDwFAqVw99glxAzIHIJJOt35ehyLr52RhKHpWn2hJpKv"].map(c=>privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(c,'base64')))).toString());
const key='monitor:loan-baseline:v1',records=JSON.parse(await kv(key));
const updates=decoded.map(([id,principal,monthly,fee,original,paymentDay,taxIncluded,autopay,target,snowballExtra])=>[id,{principal,monthly,fee,original,paymentDay,taxIncluded,autopay,target,snowballExtra,apr:0,approximate:false,snowball:true,asOf:'2026-12-31',nextMonth:'2027-01'}]);
for(const [id,fields] of updates){
 const state=await kv('monitor:milestones:'+id).catch(e=>{if(!e.message.startsWith('Storage 404'))throw e});
 if(state&&Object.hasOwn(JSON.parse(state),'principal'))throw Error('Manual override requires review');
 records[id]={...records[id],...fields};
}
const payload=JSON.stringify(records);
await kv(key,'PUT',payload);
for(let attempt=0;attempt<6;attempt++){
 if(await kv(key)===payload){console.log('Verified loan baseline');break}
 if(attempt===5)throw Error('Readback failed');
 await new Promise(resolve=>setTimeout(resolve,13000));
}
await kv(temp,'DELETE');
