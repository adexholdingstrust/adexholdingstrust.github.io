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

const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
const base=root.split('/workers/scripts/')[0]+'/storage/kv/namespaces';
const ns=(await (await fetch(base+'?per_page=100',{headers})).json()).result.find(n=>n.title==='adex-hoa-monitor-dedicated-v1');
assert.ok(ns);
const kv=async (key,method='GET',body,query='')=>{
 const r=await fetch(base+'/'+ns.id+'/values/'+encodeURIComponent(key)+query,{method,body,headers,redirect:'error'});
 if(!r.ok)throw Error('Storage '+r.status);
 return r.text();
};
const temp='monitor:setup:acquisition-v1';

import {privateDecrypt} from 'node:crypto';
const data=privateDecrypt({key:await kv(temp),oaepHash:'sha256'},Buffer.from('DxrbmOmCwDs1Thw+rUspUsb6VYzXnXy+IaVo8yCgJoEXg5NxOL8Bxobow/ACTOMGS3ZrESYBxzdM5pEFoApOBcX3khO3d/e+lcdH3kZI4XuAjdvtBoBqGryYuHeVfze82JG98VeNdt2rrK3y78AD6CHbWpqaK1QLeTxHSeqdEugSCbDKld/HtfccbWXYViQ+yudBNOqU5VnQ0zeMLzwIB1Y/0Ysy8Vz4NNhEezIqSeZuoSU18lUysUtaGCi5J4sNfrTPcfSt3HiYlxoKkz71Dfdww8JjmzJpU7fMcmfV2jsyOEh/7gTYu0op94qtFl3sfGRZlbsuaPz9aJUbqKHmPHi1JDrNc+qBmJXqx/WKnqMxHZL0iVsrGZo1ryuAkBNvEj1m5Rs8Ywyzi5MLYMLjtCMp1QSmjDu2PhITALJz2nU+sIiTibymSInnq3tvaVjiXCQzqB3svkYDH7/KvD/irkFs1XtURmcvLUUEHyfUMrGoEmHa7lNzFWdA9z14Zn86','base64')).toString();
const plans=JSON.parse(data);
assert.ok(Object.keys(plans).length===2&&['lancaster-ca-210','lancaster-ca-253'].every(id=>plans[id]?.payer==='seller'));
const key='monitor:acquisition:v1';
await kv(key,'PUT',data);
if(await kv(key)!==data)throw Error('Settings check failed');
await kv(temp,'DELETE');
console.log('Verified private acquisition settings');
