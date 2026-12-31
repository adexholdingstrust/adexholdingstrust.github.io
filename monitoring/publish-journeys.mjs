import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='570c8ac8aacdb19b3b17bb2b3ff3e304eadb8f9e4288d8f7374dd29e5137893e';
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

const marker='if(url.searchParams.get("view")==="tax-snapshots")return Response.json(';
const part=src.split(marker)[1]?.split(',{headers:{"Cache-Control":"private, no-store"')[0];
assert.ok(part);
const bills=JSON.parse(part).properties.filter(p=>['lancaster-ca-210','lancaster-ca-253'].includes(p.propertyId));
assert.equal(new Set(bills.map(p=>p.propertyId)).size,2);
const base=root.split('/workers/scripts/')[0]+'/storage/kv/namespaces';
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'};
const ns=(await (await fetch(base+'?per_page=100',{headers})).json()).result.find(n=>n.title==='adex-hoa-monitor-dedicated-v1');
assert.ok(ns);
const writes=bills.map(({propertyId,taxBillDetails:b})=>{
 const items=b.installments;
 assert.ok(b.taxYear==='2026/2027'&&b.verifiedOn==='2026-10-23'&&items.length===2&&items.every(i=>i.amount>0)&&Math.round(b.annualAssessment*100)===items.reduce((a,i)=>a+Math.round(i.amount*100),0));
 return {key:'monitor:bill:'+propertyId+':2026',value:JSON.stringify({propertyId,taxYear:b.taxYear,verifiedOn:b.verifiedOn,annualAssessment:b.annualAssessment,priorWarning:!!b.priorYearDelinquencyWarning,installments:items.map(({dueDate,amount,delinquentAfter})=>({dueDate,amount,delinquentAfter}))})};
});
const res=await fetch(base+'/'+ns.id+'/bulk',{method:'PUT',headers,body:JSON.stringify(writes)});
if(!res.ok||!(await res.json()).success) throw Error('Private bill write HTTP '+res.status);
for(const w of writes){
 const read=await fetch(base+'/'+ns.id+'/values/'+encodeURIComponent(w.key),{headers});
 if(!read.ok||await read.text()!==w.value)throw Error('Bill readback failed');
}
console.log('Verified both private Lancaster bill schedules');
