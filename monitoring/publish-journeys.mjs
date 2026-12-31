import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='f2c65ac6f56277255ab16a1f4685990588f4097b836fbc7f8a2aeae394dd6e57';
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
 if(!r.ok)throw Error('Storage '+r.status);
 return r.text();
};
const temp='monitor:setup:loan-v2';

import {privateDecrypt} from 'node:crypto';
const data=JSON.parse(privateDecrypt({key:await kv(temp),oaepHash:'sha256'},Buffer.from('RFXlEGIfgZ1Y6gwWe17Hn6jVcKB40s8tzAhC84HeEZ5hSVYTvlO4LyFUCsB4J//jU5EDnj8RW4kTU+1wTQxcZjEC2bSXO/sIyz5vphO3JtEGdHGOYm5ir8fZ0jMDsr5nWa7dTUMcgXNdW0j52SjFQuQZpzSctC0njReTqJiJbWMwc6hxpqV80lvSB/y9qeQWG4kGC7EwbgwgLUNNSqURRg0fIHqC7IPOhuE/oRcjayXcZ53UfBcHKjOM2n5BFSRr8VOFE00y+LSc/q1FVJRmr9GUcoemG85mTNIVYxZyO+pOj+vcPviBEQub1bGpGmnypEUZIAxdG4WOyJOOfWlmhnU/NVaw66sHxOlS1t8ES8U2S8xuI9Fodg09AENhAhT0gXfccJE9KUobbS8QVySxh5Q5dZAZHiVzua0lIg/Otf5Ns5VB6vA483Pc87Jeg5ceUjftF2ENqvXc+s8pQpHmgY1KWckjbc58728et4FF6H2c/A28/ZRESBnyb/GDbV+v','base64')).toString());
const records={};
for(const [id,principal,monthly,apr,fee,asOf,approximate=false] of data){
 assert.ok(principal>=0&&monthly>0);
 records[id]={principal,monthly,apr,fee,asOf,approximate};
}
const key='monitor:loan-baseline:v1';
await kv(key,'PUT',JSON.stringify(records));
if(await kv(key)!==JSON.stringify(records))throw Error('Readback failed');
await kv(temp,'DELETE');
console.log('Verified loan baseline count',data.length);
