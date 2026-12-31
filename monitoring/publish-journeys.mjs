import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='835e0269c65c1b587148adee8b9c4ce793b16ae4b3ff996b2242d494f1298abb';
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

import {acquisitionRequest} from './acquisition.mjs';
import {scheduledLoan} from './scheduled-loan.mjs';
import {spawnSync} from 'node:child_process';
const start=src.lastIndexOf('async function acquisitionRequest(');
assert.ok(start>0&&src.slice(start).trim()==="async function acquisitionRequest(req,store){\n const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});\n const ids=[\"co-townhouse\",\"co-condo\",\"ca-sfh-fallbrook\",\"lagos-sterling-greenbay-apt7\",\"lagos-ibudo-wura-house63\",\"pahrump-nv-232\",\"apache-az-464\",\"navajo-az-10\",\"elko-nv-10a-1\",\"elko-nv-10a-2\",\"iron-ut-113\",\"modena-ut-112\",\"lancaster-ca-253\",\"lancaster-ca-210\",\"valencia-nm-rge-1\",\"valencia-nm-rancho-215\"];\n const key=id=>'monitor:milestones:'+id;\n try{\n  const base=await store.get('monitor:acquisition:v1','json');\n  if(!['lancaster-ca-210','lancaster-ca-253'].every(id=>base?.[id]?.payer==='seller'))return reply({error:'Configuration unavailable'},503);\n  const loans=await store.get('monitor:loan-baseline:v1','json')||{};\n  const read=async id=>({payer:'owner',...base[id],...loans[id],paidOn:null,deedOn:null,taxOn:null,revision:'initial',...await store.get(key(id),'json')});\n  if(req.method==='GET')return reply(Object.fromEntries(await Promise.all(ids.map(async id=>[id,await read(id)]))));\n  if(req.method!=='POST'||req.headers.get('Origin')!=='https://adexholdings.com'||req.headers.get('Content-Type')!=='application/json'||req.headers.get('X-Adex-Action')!=='acquisition')return reply({error:'Invalid request'},403);\n  const raw=await req.text();\n  if(raw.length>1024)return reply({},413);\n  let input;try{input=JSON.parse(raw)}catch{return reply({},400)}\n  if(!ids.includes(input?.id))return reply({},400);\n  const {id,revision,paidOn,deedOn,taxOn}=input;\n  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());\n  const valid=d=>d===null||(typeof d==='string'&&/^20\\d\\d-\\d\\d-\\d\\d$/.test(d)&&d<=today&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d);\n  const seller=base[id]?.payer==='seller';\n  if(input.action!==undefined){\n   const current=await read(id);\n   const history=current.extras||[];\n   if(!['extra','reverse'].includes(input.action))return reply({},400);\n   if(current.revision!==revision)return reply({error:'This loan changed. Reload before continuing.'},409);\n   if(current.paidOn||!current.asOf||!Number.isFinite(current.principal))return reply({error:'An active loan and dated balance are required.'},422);\n   const stamp=new Date().toISOString();\n   const changes={revision:crypto.randomUUID(),updatedAt:stamp};\n   if(input.action==='extra'){\n    const {amount,date}=input;\n    const cents=Math.round(amount*100),before=Math.round(current.principal*100);\n    if(!Number.isFinite(amount)||!Number.isSafeInteger(cents)||cents<1||cents>before||Math.abs(cents-amount*100)>0.0001||!date||!valid(date)||date<current.asOf)\n     return reply({error:'Use a positive amount within the remaining balance and a date from the last balance through today.'},422);\n    if(history.some(e=>!e.reversedAt&&e.date===date&&e.cents===cents)&&input.confirmDuplicate!==true)\n     return reply({error:'A matching payment already exists.',duplicate:true},409);\n    changes.principal=(before-cents)/100;\n    changes.asOf=date;\n    changes.extras=[...history,{id:changes.revision,date,cents,before,previousDate:current.asOf,recordedAt:stamp}];\n   }else{\n    const last=history.findLast(e=>!e.reversedAt);\n    if(!last||last.id!==input.entry||current.asOf!==last.date||Math.round(current.principal*100)!==last.before-last.cents)\n     return reply({error:'Only the latest payment can be reversed before a new balance is entered.'},409);\n    changes.principal=last.before/100;\n    changes.asOf=last.previousDate;\n    changes.extras=history.map(e=>e===last?{...e,reversedAt:stamp}:e);\n   }\n   const saved={...current,...changes};\n   await store.put(key(id),JSON.stringify(saved));\n   return reply(saved);\n  }\n  if(![paidOn,deedOn,taxOn].every(valid)||seller&&taxOn&&(!paidOn||taxOn<paidOn))return reply({error:'Check dates and confirm payoff before transferring taxes.'},422);\n  const current=await read(id);\n  if(current.revision!==revision)return reply({error:'Record changed. Reload before saving.'},409);\n  const loan={};\n  for(const field of ['principal','monthly','fee','apr','asOf','target'])loan[field]=Object.hasOwn(input,field)?input[field]:current[field]??null;\n  const amount=x=>x===null||Number.isFinite(x)&&x>=0&&x<=1e12&&Math.abs(x*100-Math.round(x*100))<0.001;\n  if(![loan.principal,loan.monthly,loan.fee].every(amount)||loan.apr!==null&&(!Number.isFinite(loan.apr)||loan.apr<0||loan.apr>100)||!valid(loan.asOf)||loan.principal!==null&&!loan.asOf||loan.target!==null&&!/^20\\d\\d-(0[1-9]|1[0-2])$/.test(loan.target))return reply({error:'Invalid loan terms'},422);\n  const data={extras:current.extras||[],approximate:current.approximate===true&&current.principal===loan.principal,...loan,paidOn,deedOn,taxOn,payer:taxOn||!seller?'owner':'seller',revision:crypto.randomUUID(),updatedAt:new Date().toISOString()};\n  await store.put(key(id),JSON.stringify(data));\n  return reply({...current,...data});\n }catch{return reply({error:'Acquisition storage unavailable'},503)}\n}");
const code=src.slice(0,start)+scheduledLoan.toString()+'\n'+acquisitionRequest.toString()+'\n';
assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0);
const form=new FormData();
form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,bindings:settings.bindings.map(({name})=>({type:'inherit',name})),annotations:{'workers/message':'Project monthly principal on scheduled dates'}}));
form.set('worker.js',new Blob([code],{type:'application/javascript+module'}),'worker.js');
const v=await api('/versions',form);
await new Promise(r=>setTimeout(r,5000));
const details=await api('/versions/'+v.id);
const names=bs=>bs.map(b=>b.name+':'+b.type).sort().join(',');
assert.equal(names(details.resources.bindings),names(settings.bindings));
assert.equal(await current(),previous);
if(![pin,hash(code)].includes(hash(await api(''))))throw Error('Source changed');
await api('/deployments',{strategy:'percentage',versions:[{version_id:v.id,percentage:100}]});
assert.equal(await current(),v.id);
console.log('Verified projection',hash(code),v.id);
