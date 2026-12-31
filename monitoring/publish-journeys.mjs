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

const account=root.split('/workers/')[0];
for(const endpoint of ['/d1/database','/storage/kv/namespaces','/r2/buckets']){
 const r=await fetch(account+endpoint,{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN}});
 console.log('Portal capability',endpoint,r.status);
}
const pos=src.lastIndexOf('/admin/events');
console.log('Portal routing',JSON.stringify(src.slice(pos-60,pos+175).replace(/[^a-zA-Z0-9 ().=;{}'"/_!\n]/g,' ')));
console.log('Portal bindings',settings.bindings.map(b=>b.type).join(','),src.match(/(?:const|let) url = [^;]+;/g)?.map(s=>s.slice(0,70)).filter(x=>x.includes('request.url')));
console.log('Portal gate',JSON.stringify(src.slice(src.indexOf('function requireAccessIdentity(')).split('\n}')[0].match(/requireAccessIdentity|verify\w+|email|jwt|aud|allowed|return|env\.\w+|isAdmin/gi)));
