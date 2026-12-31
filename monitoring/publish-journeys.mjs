import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='27103d8e72d642597aec78b94d3143a33d104cc9e93a141778a14ad43e8de1dd';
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

import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
assert.equal(previous,'3f2288de-cd8c-4fa0-83db-a4dc3693768b');
const hoa=JSON.parse(readFileSync('monitoring/hoa-portals.json','utf8'));
const tax=JSON.parse(readFileSync('monitoring/county-tax-registry.json','utf8'));
assert.equal(hoa.accounts.length,3);
assert.ok(tax.properties.some(p=>p.taxBillDetails));
const start=src.indexOf('if (url.pathname === "/finance-api/financials"');
const at=src.indexOf('if(url.searchParams.get("view")==="property-metadata")',start);
assert.ok(start>0&&at>start&&at-start<300&&src.slice(start,at).includes('if (!access.ok) return access.res;'));
const code=src.slice(0,at)+Object.entries({hoa,tax}).map(([key,data])=>'if(url.searchParams.get("view")==="'+key+'-snapshots")return Response.json('+JSON.stringify(data)+',{headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});\n  ').join('')+src.slice(at);
console.log('Portal digest',hash(code));
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0,'Worker syntax check');
const form=new FormData();
form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,
 bindings:settings.bindings.map(({name})=>({type:'inherit',name})),annotations:{'workers/message':'Protect finance snapshots'}}));
form.set('worker.js',new Blob([code],{type:'application/javascript+module'}),'worker.js');
const v=await api('/versions',form);
console.log('Staged revision',v.id);
await new Promise(r=>setTimeout(r,5000));const details=await api('/versions/'+v.id);
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
if(names(details.resources.bindings)!==names(settings.bindings))throw Error('Bindings changed');
assert.equal(await current(),previous);
if(![pin,hash(code)].includes(hash(await api(''))))throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified activity deployment',v.id,'Previous',previous);