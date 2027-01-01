import {adexJourneys,journeyCron} from './journeys.mjs';
import {adexHealth} from './health-data.mjs';
import {hybridEnv} from './hybrid-store.mjs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='1ef895509de05347cf8f251f278e6f57ac8750fc5e6c3cd2f0fdde370a5faefc';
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
assert.ok(settings.bindings.some(b=>b.name==='ADEX_DATA'&&b.type==='d1'));
const old="function hybridEnv(env){\n const db=env.ADEX_DATA;\n if(!db)return env;\n function wrap(kv,visits){\n  if(!kv)return kv;\n  const routed=k=>visits?/^(journey:(open:|history:|health$))/.test(k):/^(monitor:(snapshot:|milestones:|delivery:|health$|coverage:|payment-state|balance-notice:|hoa-progress:|bill:)|risk:review:)/.test(k);\n  const now=()=>Math.floor(Date.now()/1000);\n  return new Proxy(kv,{get(target,prop){\n   if(prop==='get')return async(k,opt)=>{\n    if(!routed(k))return kv.get(k,opt);\n    const row=await db.prepare('SELECT val,expires FROM adex_records WHERE k=?').bind(k).first();\n    if(!row)return kv.get(k,opt);\n    if(row.expires!==null&&row.expires<=now())return null;\n    const type=typeof opt==='string'?opt:opt?.type;\n    if(type&&type!=='text'&&type!=='json')throw Error('Unexpected data format');\n    return type==='json'?JSON.parse(row.val):row.val;\n   };\n   if(prop==='put')return async(k,val,opt={})=>{\n    if(!routed(k))return kv.put(k,val,opt);\n    if(typeof val!=='string')throw Error('Unexpected record type');\n    const exp=opt.expiration??(opt.expirationTtl?now()+opt.expirationTtl:null);\n    const result=await db.prepare('INSERT INTO adex_records(k,val,meta,expires,changed) VALUES(?,?,?,?,?) ON CONFLICT(k) DO UPDATE SET val=excluded.val,meta=excluded.meta,expires=excluded.expires,changed=excluded.changed').bind(k,val,JSON.stringify(opt.metadata??null),exp,Date.now()).run();\n    if(!result.success)throw Error('Storage failed');\n   };\n   if(prop==='delete')return async k=>{\n    if(!routed(k))return kv.delete(k);\n    if(k.startsWith('journey:open:')){\n     if(legacy.has(k))await kv.delete(k);\n     return db.prepare('DELETE FROM adex_records WHERE k=?').bind(k).run();\n    }\n    throw Error('Unsupported removal');\n   };\n   if(prop==='list'&&visits)return async opts=>{\n    const prefix=opts?.prefix;\n    if(!prefix?.startsWith('journey:open:')&&!prefix?.startsWith('journey:history:'))return kv.list(opts);\n    const result=await db.prepare(\"SELECT k,meta FROM adex_records WHERE k>=? AND k<? AND (expires IS NULL OR expires>?) ORDER BY k\").bind(prefix,prefix+'~',now()).all();\n    const keys=result.results.map(r=>({name:r.k,metadata:JSON.parse(r.meta)}));\n    if(prefix==='journey:open:'&&Date.now()<Date.parse('2027-01-04T12:00:00Z')){\n     let cursor;\n     do{\n      const p=await kv.list({prefix,cursor});\n      for(const e of p.keys){legacy.add(e.name);keys.push(e)}\n      cursor=p.list_complete?null:p.cursor;\n     }while(cursor);\n    }\n    return {keys,list_complete:true};\n   };\n   const v=target[prop];return typeof v==='function'?v.bind(target):v;\n  }});\n }\n const legacy=new Set();\n return {...env,ADEX_KV:wrap(env.ADEX_KV,true),ACQUISITION_STORE:wrap(env.ACQUISITION_STORE,false),HOA_MONITOR_KV:wrap(env.HOA_MONITOR_KV,false)};\n}";
const marker="if(admin&&['compliance','review'].includes(body.action)){";
assert.equal(src.split(old).length,2);assert.equal(src.split(marker).length,2);
const code=src.replace(old,()=>hybridEnv.toString()).replace(marker,()=> "if(admin&&body.action==='systemHealth')return reply(200,await adexHealth(env.ADEX_DATA));\n "+marker)+'\n'+adexHealth.toString()+'\n';
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0);
const form=new FormData();
const bindings=settings.bindings.map(({name})=>({type:'inherit',name}));

form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,bindings,annotations:{'workers/message':'Route Adex visitor sessions and private milestone edits through D1'}}));
form.set('worker.js',new Blob([code],{type:'application/javascript+module'}),'worker.js');
const v=await api('/versions',form);
await new Promise(r=>setTimeout(r,4500));
const details=await api('/versions/'+v.id);
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
assert.equal(names(details.resources.bindings),names(settings.bindings));
assert.equal(await current(),previous);
if(![pin,hash(code)].includes(hash(await api(''))))throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified projection',hash(code));
