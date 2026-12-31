import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='bea6e542adfc6d67fdb50918844fe21e8e6d044fa3b27b193ab0258a022bcaae';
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
const source="import { DurableObject } from 'cloudflare:workers';\nexport class InvestorVault extends DurableObject {async fetch(){return new Response(null,{status:403})}}\nexport default {fetch(){return new Response(null,{status:404})}};";
const vaultRoot=root.replace(/adex-trust-security$/,'adex-investor-vault');
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
const status=await fetch(vaultRoot+'/settings',{headers});
console.log('Portal service status',status.status);
if(status.status!==404)throw Error('Expected unused service');
const form=new FormData();
form.set('metadata',JSON.stringify({main_module:'vault.js',compatibility_date:'2026-01-01',bindings:[],migrations:{new_tag:'v1',steps:[{new_sqlite_classes:['InvestorVault']}]}}));
form.set('vault.js',new Blob([source],{type:'application/javascript+module'}),'vault.js');
const r=await fetch(vaultRoot,{method:'PUT',body:form,headers});
const out=await r.json();
console.log('Portal service',r.status,out.success,out.errors?.map(x=>x.message.slice(0,160)));
if(!out.success)throw Error('Vault service unavailable');
