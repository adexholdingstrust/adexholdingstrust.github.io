import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='4dd4ad929d9821057c76bef92ecea361915625e524a4c63332fdc064c2b3a852';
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
 if(!r.ok){if(r.status===404&&method==='GET')return 'null';throw Error('Storage '+r.status)}
 return r.text();
};
const temp='monitor:setup:land-v4';

import {privateDecrypt,randomUUID} from 'node:crypto';
import {acquisitionRequest} from './acquisition.mjs';
const privateKey=await kv(temp);
const decoded=JSON.parse(Buffer.concat(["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"].map(c=>privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(c,'base64')))).toString());
const get=async k=>JSON.parse(await kv(k));
const changes=[];
const baseline='monitor:loan-baseline:v1',loans=await get(baseline);
for(const [id,fields] of Object.entries(decoded)){
 const key='monitor:milestones:'+id,old=await get(key)||{};
 if(old.paidOn&&fields.paidOn)fields.paidOn=old.paidOn;
 if(old.paidOn&&fields.holder==='financier')throw Error('Review paid status');
 const {paidOn,...terms}=fields;
 loans[id]={...loans[id],...terms};
 const record={paidOn:null,deedOn:null,taxOn:null,...old,...fields,revision:randomUUID(),updatedAt:new Date().toISOString()};
 changes.push([key,JSON.stringify(record)]);
}
changes.unshift([baseline,JSON.stringify(loans)]);
for(const [key,value] of changes)await kv(key,'PUT',value);
for(let i=0;i<6;i++){
 const result=await acquisitionRequest(new Request('https://adexholdings.com/api/finance-api/financials?view=acquisition'),{get});
 const plans=await result.json();
 if(result.ok&&Object.entries(decoded).every(([id,fields])=>Object.entries(fields).every(([k,v])=>plans[id][k]===v)&&(fields.holder==='trust'?!!plans[id].paidOn&&!plans[id].nextDue:!!plans[id].nextDue))){
 console.log('Verified loan readback');break;
 }
 if(i===5)throw Error('Readback failed');
 await new Promise(r=>setTimeout(r,13000));
}
await kv(temp,'DELETE');
