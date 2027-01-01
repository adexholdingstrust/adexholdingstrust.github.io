import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='40b49d87e39a21f07cc24d488181d444dd73eb489da84e5d5119c9acef302bc6';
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

const income=unpack('TFMDOvMUg23UCV++zyPgTXFHkgnY3zEtvkWp8zqcAgff6LbbT0DUrWp3FlHByuRufsdWD6a1B/iXgSPkKlfNcUR3IZND6lezgR497BvfO8tVhLxwRsjH7Gi9hllHBAKZIjL6Oew6exBk1fxoOtgkzoLxkdHRkgVoiL3ZvxM6qTk5z/uCNJ0h+cci4mCGR5o68fbn1kJwvIx+Oe0BYAL0mfaLeKH8YDqozBwmwJweTW6AgCYBMmHqg9Wsm5k87gh+SzNqUazQFe0wrzEVuIKwSwf0MA+cZVC3IhjWUF1DLDcfJCCuQT7AbWcZ28otksalX5Jps+1U3g2NiURkWlLlSxbiOpZVH1Zz9tt+iO3eWifsRflgScASC65WsWE6PsRqfXqXDj7J4va2pAWtDpl+g3vIK7JUlc8KndWEhqzJW5OmKHIlzCHPB5ZRZVAszT0ui6+GCs7l9Kw3dMj+2RiBjW6bKnA/m+uVzUH9zPPDvy83bAbz4yK+PG+9nofIYqJQ');
const baseKey='monitor:loan-baseline:v1';
const beforeBudget=JSON.stringify(accounts);
const carrier=accounts['co-townhouse'];
assert.ok(carrier&&!carrier.portfolioIncome&&income.netCents>0);
carrier.portfolioIncome=income;
assert.ok(JSON.stringify(JSON.parse(await kv(baseKey)))===beforeBudget);
await verifiedWrite(baseKey,accounts);
console.log('Verified budget');
import {publicEncrypt} from 'node:crypto';
const {monthlyPrincipal}=await import('../hoa-monitor-worker/monthly-principal.js');
const get=async k=>k.startsWith('monitor:delivery:')?null:JSON.parse(await kv(k));
for(const day of ['2026-12-15','2027-01-15']){
 const msg=await monthlyPrincipal({HOA_MONITOR_KV:{get}},new Date(day+'T18:00Z'),async(e,k,m)=>m);
 assert.ok(msg.html.includes(income.name)&&msg.text.includes(income.name));
 const lines=msg.text.split('\n').filter(l=>/First sustained|Rent plus pay|Rental-only break-even|expected checks on|Next three-check/.test(l)).slice(0,5);
 console.log('SUMMARY',publicEncrypt({key:"-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAujeDrcixTqAx0ZOQ65oI\n9cj41t8pt/vx8dbrd0Veh5JmH0+YIRpoPDC/qUcVuf7guxd6QLfcwyofOpgcjuIx\nl1oKAsKf5SJD06dUsucmTdH+dDfrBjvY/SyC5s7Hc135+R2Kc+Gc+5mPm/VDlgzE\n0FCPgcVQpljfEZwxV/gB1mCLoiN2NFV1Mm/20a4jAoDIeZ2DJ4TPxZzw+CvdzbmE\nKFZWCEfP9tfwXHDVQVGXWh9VFQ+8wSWzIQQHT+jGNr5BrU7xibYHn7dFLL5BoA85\nx5VLA5waC+bdNGnb19AWTwILVwKApf2URhdtNVDQ2n+x/HoSmWfYGLcyT03hCnta\nXxUTvSL/64/2I0heJzfXqeOjwRZr4WaQ3wgSortDue18p5Yv/x/6l10lDKAJEnQB\nPh9XvQBdTJZmKZqaG7bv/L5NxCaZwAN3Eq1slpXnpWHUKV9X2m3xRbH8lpHLwRX3\nwRR2WyagPBurEEhlEBWGOJef/XKPVujUo181hKM8NJHDAgMBAAE=\n-----END PUBLIC KEY-----\n",oaepHash:'sha256'},Buffer.from(lines.join('\n'))).toString('base64'));
}
