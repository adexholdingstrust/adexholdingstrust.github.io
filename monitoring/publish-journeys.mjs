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

const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'};
const zones=await fetch('https://api.cloudflare.com/client/v4/zones?name=adexholdings.com',{headers,redirect:'error'});
const zone=(await zones.json()).result?.find(z=>z.name==='adexholdings.com'&&z.account.id==='8956c5a630c91f81296ffb3e8f9a7532');
console.log('Portal zone available',zones.status,!!zone);
if(zone){
 const files=['assets/financials.js','assets/financials.js?v=private1','finance.js','investors.html','privacy.html','hoa-monitor.html','trust-portfolio-summary.pdf'].flatMap(p=>['https://adexholdings.com/','https://www.adexholdings.com/'].map(h=>h+p));
 const purged=await fetch('https://api.cloudflare.com/client/v4/zones/'+zone.id+'/purge_cache',{method:'POST',headers,body:JSON.stringify({files}),redirect:'error'});
 console.log('Portal targeted cache refresh',purged.status,(await purged.json()).success);
}
