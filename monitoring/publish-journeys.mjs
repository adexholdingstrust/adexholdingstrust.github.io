import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='157a362c61d06d29a86e3f66d2142eb3a30e02871e78a8e500470b555eff4880';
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
const temp='monitor:setup:loans-v3';

import {randomUUID} from 'node:crypto';
const id='co-townhouse';
const baseline='monitor:loan-baseline:v1',key='monitor:milestones:'+id;
const records=JSON.parse(await kv(baseline)),state=JSON.parse(await kv(key));
const adjust=p=>{
 const half=p.semiMonthly||p.biweekly;
 if(!(half>0&&Math.round(half*200)===Math.round(p.monthly*100)))throw Error('Verify installment');
 return {...p,semiMonthly:null,biweekly:half,anchor:null};
};
records[id]=adjust(records[id]);
const saved={...state,...adjust({...records[id],...state}),revision:randomUUID()};
for(const [k,value] of [[baseline,records],[key,saved]]){
 const payload=JSON.stringify(value);
 await kv(k,'PUT',payload);
 for(let i=0;await kv(k)!==payload;i++){
  if(i===5)throw Error('Readback failed');
  await new Promise(r=>setTimeout(r,12000));
 }
}
console.log('Verified loan frequency');
