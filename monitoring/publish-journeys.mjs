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
const data=JSON.parse(privateDecrypt({key:await kv(temp),oaepHash:'sha256'},Buffer.from('fY67deWM9EJb5JJqVr+N2qtLXJO8zgwSeCxNqC9x6Va9A1dJGxsDemEr5jCsi1J4GzYKBZye3U2+8KFxc5uuJM8/IyMpz/awC2jSFnElwHVvgUi3eYtJAtntT9bwM4E1bp/2gcqUCegGh/kF+XDYd60uz1AP3tx+kkbEdJ+2d3DoQHqMqLMXnOLYPpksftwrRdlP7KPcTEtKTRDOLEEH1bfEQOdPRVxivFiBdVGzJJGN4c6q3S+oFrTQTdObcitkSuZyh5Gd5Ix3cIbnuO9q5QRAaUYKiMrEKlFYDRD8jz8xWQZW5jcoZR/q4kFg02ak7frxkwfX9/2nQu5y1k/MWd7kIry1JgL7rQeOaG6NN1XTvmSVb/E0W6GFsJ/BTy+HJG/t+iV5nz7Vv566D/ukUH75slzSGXRg2wtp/Q8KQSLJNV7MzBX03Sg/anKmG/GtP0HIc3ln475O7XD/mGLz7LBv5TJqfpdy9QHWt2M6Dr1WBrAW9LW109aXACREK3f8','base64')).toString());
const records={};
for(const [id,principal,monthly,apr,fee,asOf] of data){
 assert.ok(principal>=0&&monthly>0);
 records[id]={principal,monthly,apr,fee,asOf};
}
const key='monitor:loan-baseline:v1';
await kv(key,'PUT',JSON.stringify(records));
if(await kv(key)!==JSON.stringify(records))throw Error('Readback failed');
await kv(temp,'DELETE');
console.log('Verified loan baseline count',data.length);
