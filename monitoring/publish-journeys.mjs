import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='0986a7be34c7d83e24c677c95b41cc5a224675fab526262d948192f57a945cae';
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
const temp='monitor:setup:loans-v2';

import {privateDecrypt,randomUUID} from 'node:crypto';
import {acquisitionRequest} from './acquisition.mjs';
const privateKey=await kv(temp);
const decoded=JSON.parse(Buffer.concat(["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"].map(c=>privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(c,'base64')))).toString());
const get=async k=>JSON.parse(await kv(k));
const changes=[];
const baseline='monitor:loan-baseline:v1',loans=await get(baseline);
for(const [id,fields] of Object.entries(decoded)){
 const key='monitor:milestones:'+id,old=await get(key)||{};
 if(old.extras?.length||old.regular?.length||old.paidOn&&!fields.paidOn)throw Error('Existing history requires review');
 if(old.paidOn&&fields.paidOn===fields.confirmedOn)fields.paidOn=old.paidOn;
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
 if(result.ok&&Object.entries(decoded).every(([id,fields])=>Object.entries(fields).every(([k,v])=>plans[id][k]===v)&&!!plans[id].nextDue!==!!fields.paidOn)){
 console.log('Verified loan readback');break;
 }
 if(i===5)throw Error('Readback failed');
 await new Promise(r=>setTimeout(r,13000));
}
await kv(temp,'DELETE');
