import {adexJourneys,journeyCron,assemble} from './journeys.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='cd48d602564e9fbf1945308464125097249e9ebf612a9eede6c81bd6c3d98517';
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

const schedules=async()=>{const d=await api('/schedules');return d.schedules||d};
const before=await schedules();
if(before.length && !before.every(x=>x.cron==='*/2 * * * *'))throw Error('Unexpected schedule');
if(hash(src)!==pin)throw Error('Check current version '+hash(src));
assert.equal(previous,'279efb73-a364-4a67-9de1-36a3e8d06bf3');
const settings=await api('/settings');
const code=assemble(src,adexJourneys,journeyCron);
console.log('New bundle digest',hash(code));
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0,'Worker syntax check');
const form=new FormData();
form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,
 bindings:settings.bindings.map(({name})=>({type:'inherit',name})),annotations:{'workers/message':'Adex private visitor activity and idle summaries'}}));
form.set('worker.js',new Blob([code],{type:'application/javascript+module'}),'worker.js');
const v=await api('/versions',form);
console.log('Staged revision',v.id);
const details=await api('/versions/'+v.id);
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
if(names(details.resources.bindings)!==names(settings.bindings))throw Error('Bindings changed');
assert.equal(await current(),previous);
if(![pin,hash(code)].includes(hash(await api(''))))throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified activity deployment',v.id,'Previous',previous);

if(!before.length)await api('/schedules',[{cron:'*/2 * * * *'}],'PUT');
assert.ok((await schedules()).some(x=>x.cron==='*/2 * * * *'));
console.log('Verified summary schedule');
