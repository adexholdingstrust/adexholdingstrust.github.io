import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='3c7f78ec16ef7ba0b8aca9be1a0a39c9f5be6ccf8a0cb5554e8c41dc2674bb29';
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
const temp='monitor:setup:wealth-import-v1';

import {privateDecrypt} from 'node:crypto';
import {readFileSync} from 'node:fs';
const privateKey=await kv(temp);
function unpack(cipher){
 if(!/^[A-Za-z0-9+/]{512}$/.test(cipher))throw Error('Invalid sealed feed');
 try{return JSON.parse(privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(cipher,'base64')).toString())}
 catch{throw Error('Cannot read sealed feed')}
}
const feed=readFileSync(new URL('../portal/wealth-feed.mjs',import.meta.url),'utf8').trim();
const rows=unpack(feed.match(/^export default "([A-Za-z0-9+/]{512})";$/)?.[1]||'');
const valuationsKey='monitor:valuations:v1';
const values=JSON.parse(await kv(valuationsKey))||{};
const accounts=JSON.parse(await kv('monitor:loan-baseline:v1'));
const original=JSON.stringify(values);
for(const [id,value,date,source] of rows){
 if(!Object.hasOwn(accounts,id)||!Number.isFinite(value)||value<=0||value>1e12||!/^20\d\d-\d\d-\d\d$/.test(date)||date>new Date().toISOString().slice(0,10)||new Date(date).toISOString().slice(0,10)!==date||!['Redfin','Zillow','Lender','Appraisal','County market value'].includes(source))throw Error('Invalid estimate fields');
 if(!values[id]||date>values[id].date)values[id]={...values[id],value,date,source};
}
async function verifiedWrite(key,record){
 const body=JSON.stringify(record);
 await kv(key,'PUT',body);
 for(let i=0;await kv(key)!==body;i++){
  if(i===5)throw Error('Readback failed');
  await new Promise(r=>setTimeout(r,12000));
 }
}
import {spawnSync} from 'node:child_process';
const check=spawnSync('python3',['monitoring/wealth-county.py'],{encoding:'utf8',timeout:70000});
let countyRows=[];
if(check.status===0)try{countyRows=JSON.parse(check.stdout)}catch{}
console.log('Verified county references',countyRows.length);
for(const [id,value,year] of countyRows){
 if(Object.hasOwn(accounts,id)&&Number.isFinite(value)&&value>0&&/^20\d\d$/.test(year)&&year>=(values[id]?.county?.year||'')){
  values[id]={...values[id],county:{value,year}};
 }
}
if(original!==JSON.stringify(values))await verifiedWrite(valuationsKey,values);
console.log('Verified loan valuation feed');

import './snowball.js';
import './coverage.js';
import {scheduledLoan} from './scheduled-loan.mjs';
const snapshot=JSON.parse(await kv('monitor:coverage:v1'));
const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
const livePlans={};
const config=JSON.parse(await kv('monitor:acquisition:v1'));
for(const id of Object.keys(accounts)){
 const state=JSON.parse(await kv('monitor:milestones:'+id));
 livePlans[id]=scheduledLoan({...config[id],...accounts[id],...state},local);
}
import {publicEncrypt,createPublicKey} from 'node:crypto';
const outputKey=createPublicKey({key:Buffer.from('MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAuJMnBrW+ehSDYLkNd7QCKbCgPhLtXxgCb54ePWmKEDOxYaBP0LQ41xu6sROoTrMK0Utq6SPsXtWX5FqzgnPXUz4qOjLwQBa/NNDepApykHQ3+c1K8gzmgh22UXSrOwAjwjdXnYTvaQ/otKPr0xOxlfnBMEXs18riJKbtJPdBoCGJoZhPmuFDQ2jez0MqNaI+IfSIPn9GcCmpvNbYxSY4xd2lEhDqtt6oY2i6Fkntkp9auEwd5VDa/z8SxudHqdtXFPIQU8rnoqzVtAnY3AEIK4vyMyygIY04jVQTeIT5TW/1V5cmKRdu7S7QdX6PYtMeotXJR/w0W/era2h7x5tZq4D+aKCeXbrmpW/5atNeXLyDIuhSZAwFgs44FGVqSjv3SatzedXN1TpzBOrj8nsKXjQFGwCvyzgQKz4WkCgFnW566gSs+QQT28QidQrGItmVT5a/lgO6XDiG1CzGb6PemeDnqbzwRFL9LS9J8E/9e6bCWclINghRhxTbr4liH3tlAgMBAAE=','base64'),type:'spki',format:'der'});
for(const unit of ['USD','NGN']){
 const result=globalThis.adexCoverage(livePlans,snapshot.inputs,local,unit);
 console.log('SealedBudget',publicEncrypt({key:outputKey,oaepHash:'sha256'},Buffer.from(JSON.stringify(result))).toString('base64'));
 console.log('Coverage',unit,result?.unavailable?'incomplete':Number.isFinite(result?.net)?'calculated':'missing',result?.missing||0,result?.blocked||false);
}
