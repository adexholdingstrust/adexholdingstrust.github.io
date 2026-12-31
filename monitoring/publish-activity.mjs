import {adexNotice} from './public-activity.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='35153d4152b3d709212042731c3fdfe5c144d79d2207897cf67b42950e9f2de6';
const hash=s=>createHash('sha256').update(s).digest('hex');
async function api(path,body) {
 const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
 if(body && !(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body)}
 const r=await fetch(root+path,{headers,method:body?'POST':'GET',body,redirect:'error'});
 if(path===''&&r.ok){const part=(await r.formData()).get('worker.js');return typeof part==='string'?part:await part.text()}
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
const staged='279efb73-a364-4a67-9de1-36a3e8d06bf3';
const src=await api('');
const version=await api('/versions/'+staged);
const active=(await api('/deployments')).deployments[0];
console.log('Current revision',previous,'source',hash(src),'contains renderer',src.includes(adexNotice.toString()),'active since',active.created_on,'staged at',version.metadata.created_on);
if(previous===staged){console.log('Already installed');process.exit(0)}
assert.ok(Date.parse(active.created_on)<Date.parse(version.metadata.created_on));
assert.ok(hash(src)===pin||src.includes(adexNotice.toString()));
const latest=await api('/versions');
assert.equal(latest.items[0].id,staged);
const settings=await api('/settings');
const v=version;

const details=v;
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
if(names(details.resources.bindings)!==names(settings.bindings))throw Error('Bindings changed');
assert.equal(await current(),previous);
if(hash(await api(''))!==hash(src))throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified activity deployment',v.id,'Previous',previous);
