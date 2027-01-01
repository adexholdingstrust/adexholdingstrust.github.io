import {adexJourneys,journeyCron} from './journeys.mjs';
import {hybridEnv} from './hybrid-store.mjs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='df934927bac01d14cfb92a8cc0b290fa4c24a2454166b87e573085d433017483';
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

const id='263bf23c-7736-4951-86c4-236f5f8037da';
const token=process.env.CLOUDFLARE_API_TOKEN;
async function sql(sql){
 const r=await fetch(root.split('/workers/scripts/')[0]+'/d1/database/'+id+'/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({sql}),redirect:'error'});
 const d=await r.json();
 if(!r.ok||!d.success||!d.result[0].success)throw Error('D1 verification failed');
 return d.result[0].results;
}
const rows=await sql("SELECT verified_at FROM migration_state WHERE id='kv-copy'");
assert.ok(rows.length&&Date.now()-rows[0].verified_at<3600000);
assert.ok(!settings.bindings.some(b=>b.name==='ADEX_DATA'));
const marker='async fetch(request, env, investorContext) {';
assert.equal(src.split(marker).length,2);
const code=src.replace(marker,marker+'\n env=hybridEnv(env);').replace('scheduled:journeyCron,','scheduled:(c,e,x)=>journeyCron(c,hybridEnv(e),x),')+'\n'+hybridEnv.toString()+'\n';
assert.ok(code.includes('journeyCron(c,hybridEnv(e),x)'));
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0);
const form=new FormData();
const bindings=settings.bindings.map(({name})=>({type:'inherit',name}));
bindings.push({type:'d1',name:'ADEX_DATA',id});
form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,bindings,annotations:{'workers/message':'Route Adex visitor sessions and private milestone edits through D1'}}));
form.set('worker.js',new Blob([code],{type:'application/javascript+module'}),'worker.js');
const v=await api('/versions',form);
await new Promise(r=>setTimeout(r,4500));
const details=await api('/versions/'+v.id);
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
assert.equal(names(details.resources.bindings),names([...settings.bindings,{name:'ADEX_DATA',type:'d1'}]));
assert.equal(await current(),previous);
if(![pin,hash(code)].includes(hash(await api(''))))throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified projection',hash(code));
