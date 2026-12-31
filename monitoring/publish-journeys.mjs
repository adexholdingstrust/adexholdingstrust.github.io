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

import {acquisitionRequest} from './acquisition.mjs';
import {spawnSync} from 'node:child_process';
const catalog=JSON.parse(src.split('if(url.searchParams.get("view")==="property-metadata")return Response.json(')[1].split(',{headers:{"Cache-Control":"private, no-store"')[0]);
const all=[...catalog.rentals,...catalog.lands];
console.log('Portfolio count',all.length);

const ids=["co-townhouse","co-condo","ca-sfh-fallbrook","lagos-sterling-greenbay-apt7","lagos-ibudo-wura-house63","pahrump-nv-232","apache-az-464","navajo-az-10","elko-nv-10a-1","elko-nv-10a-2","iron-ut-113","modena-ut-112","lancaster-ca-253","lancaster-ca-210","valencia-nm-rge-1","valencia-nm-rancho-215"];
console.log('Portfolio count missing',ids.filter(id=>!all.some(p=>p.id===id)).join(','),'extra',all.filter(p=>!ids.includes(p.id)).length);
console.log('Portfolio count mortgage fields',Object.keys(all[0].Mortgage||{}).join(','));
