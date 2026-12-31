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
 if(path===''&&r.ok)return (await r.formData()).get('worker.js');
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
if(src.includes('function adexNotice(')&&src.includes(adexNotice.toString())){console.log('Already installed');process.exit(0)}
assert.equal(hash(src),pin,'Production changed. Recheck the notification block.');
const settings=await api('/settings');
const window={};
runInNewContext(readFileSync('assets/data.js','utf8'),{window},{timeout:1000});
const inventory={};
for(const key of ['lands','rentals'])inventory[key]=window.ADEX_DATA[key].map(({id,name,city,state,country,county,acres,parcelId})=>({id,name,city,state,country,county,acres,parcelId}));
const at=src.indexOf('Adex Public View');
const start=src.lastIndexOf('if (',at-200);
const end=src.indexOf('return ',at);
assert.equal(at-start,286);
assert.equal(end-at,459);
assert.equal(src.slice(start,end).trim().endsWith('}'),true);
const replacement=`
  // Public email only. Existing analytics and authentication are unchanged.
  try {
    const notice = adexNotice(body, event, ${JSON.stringify(inventory)});
    if (notice && ['https://adexholdings.com','https://www.adexholdings.com'].includes(request.headers.get('Origin')) && !isLikelyBot(request)) {
      const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode([event.ip,event.ua].join('|')));
      const visitor = Array.from(new Uint8Array(digest).slice(0,12)).join('-');
      const key = 'activity:' + visitor + ':' + eventType + ':' + notice.key;
      if (await rateLimit(env,key,1,60) && await rateLimit(env,'activity:visitor:'+visitor,25,300) && await rateLimit(env,'activity:total',100,60)) {
        await sendEmailAlert(env, notice.subject, notice.text, notice.html);
      }
    }
  } catch { console.warn('Public notification unavailable'); }
  `;
const code=src.slice(0,start)+replacement+src.slice(end)+'\n'+adexNotice.toString()+'\n';
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0,'Worker syntax check');
const form=new FormData();
form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,
 bindings:settings.bindings.map(({name})=>({type:'inherit',name})),annotations:{'workers/message':'Adex branded website, filter and listing alerts'}}));
form.set('worker.js',new Blob([code],{type:'application/javascript+module'}),'worker.js');
const v=await api('/versions',form);
console.log('Staged revision',v.id);
const details=await api('/versions/'+v.id);
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
if(names(details.resources.bindings)!==names(settings.bindings))throw Error('Bindings changed');
assert.equal(await current(),previous);
if(hash(await api(''))!==pin)throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified activity deployment',v.id,'Previous',previous);
