import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='157a362c61d06d29a86e3f66d2142eb3a30e02871e78a8e500470b555eff4880';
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
const temp='monitor:setup:loans-v3';

import {privateDecrypt,randomUUID} from 'node:crypto';
import {acquisitionRequest} from './acquisition.mjs';
const privateKey=await kv(temp);
const decoded=JSON.parse(Buffer.concat(["LRoZObaCpPHo2uyvaPr3XQ2SW6dnse3OMTTci6hYTxJ21pBCVcK9WkuZMpYY1qrGAHCaxRkewRxWZp7oslbAKA5n6nZ/Hu+vZhNEcsx6N4Nt3QCA7FsOHF/cEOCSEGZDlB2KIl32ypPib5Em/8s42abb6yGiZKTpAaPgEFxX0k7ii60hGbNND3IBZW1zE9M2ZQZO+tAD3+FhmICeIBobEylg2j8wUj610PWmp0emNa8A1wbX6izzNgSkJRJClneJRa/Lc98L878DUBLMxq9eTvchntjDQpLubFC7FDPs5gDIGeB3lC1MVToIfwGV9imsJPE+WkBu918VlQx1ED8d+snFy3uq1ldbYY+MKRyb5psSz6/WTw64Lb2knQ6OovP4cypdnLy4gr2CB7HugNzV3LnNXF0yQipCJOvj5AoiVel84E/9zw950y6WVrSKMyXypnN7fh43L+FFFAQpZfjzzy8UNktw9NlLkAv+1J3Nx0ZtqxWtZYsnCBfw6L0uyTrB","sHu1qyGmvAX5LBUQqgYPXZ8W94tPThy0gWYsZ4AURYaFC0O3xffT9H+eTp7VgUrW/Fx4ehIssnKgCDy10MlT37VaBaahyQmY6ZTKlGwk8caG7ydKhAgB9cXO5rVk8HbZG2GgjwLp0rWXU1F2g28ArhEnS0MXOwAqgyO7Crsscsdw41iGWNASeOPI+MlgM2UiQTVokpv2sVGxNQQ2u8HQ4mIGCOCLXP3gyKuvjpGdfqCp2b4orDY4UYZyPqe/zHdfO56dOVAPmHAdGuOpSZJm+WEE6kxeCQel0IMoVqf4ndTNihKK9S6Hpdj4/AEgWE+8TV1hsgsO8aj6gdcBiVbTbZEBmxmDn7RKMV4LcbvuotQbeHi+wmGibkbVxOj/474w7uxl4ZecfdZOO7Spt6IBxXpPm7LaTKQK1XglxPDQaN1CtsCgCdJ5BYdQtd9fpzelJowdHcGzw3fzXrS/JGr299C8rQ7LnARUNZ5fCZ2PwfSRJjgV7xcWWxzg0CuqF+UO"].map(c=>privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(c,'base64')))).toString());
const get=async k=>JSON.parse(await kv(k));
const changes=[];
const baseline='monitor:loan-baseline:v1',loans=await get(baseline);
for(const [id,fields] of Object.entries(decoded)){
 const key='monitor:milestones:'+id,old=await get(key)||{};
 if(!old?.lender)throw Error('Missing account');
 if(old.extras?.length||old.regular?.length||old.paidOn&&!fields.paidOn)throw Error('Existing history requires review');
 if(old.paidOn&&fields.paidOn===fields.confirmedOn)fields.paidOn=old.paidOn;
 const {paidOn,...terms}=fields;
 loans[id]={...loans[id],...terms};
 const record={paidOn:null,deedOn:null,taxOn:null,...old,...fields,revision:randomUUID(),updatedAt:new Date().toISOString()};
 changes.push([key,JSON.stringify(record)]);
}
changes.unshift([baseline,JSON.stringify(loans)]);
for(const [key,value] of changes)await kv(key,'PUT',value);
for(let i=0;i<6;i++){
 const result=await acquisitionRequest(new Request('https://adexholdings.com/api/finance-api/financials?view=acquisition'),{get});
 const plans=await result.json();
 if(result.ok&&Object.entries(decoded).every(([id,fields])=>Object.entries(fields).every(([k,v])=>plans[id][k]===v)&&!!plans[id].nextDue!==!!fields.paidOn)){
 console.log('Verified loan readback');break;
 }
 if(i===5)throw Error('Readback failed');
 await new Promise(r=>setTimeout(r,13000));
}
await kv(temp,'DELETE');
