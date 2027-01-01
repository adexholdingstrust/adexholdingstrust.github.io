import {adexJourneys,journeyCron} from './journeys.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
const pin='4ddf80bbf696ff37b500464fe98537ca784c4d410444f7fedcb38f162b7a7fa8';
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

assert.ok(before.some(s=>s.cron==='*/2 * * * *'));
const settings=await api('/settings');
for(const name of ['ADEX_KV','BREVO_API_KEY','ALERT_EMAIL'])assert.ok(settings.bindings.some(b=>b.name===name));
console.log('Verified deployed revision, summary bindings and schedule');

assert.ok(settings.bindings.some(b=>b.name==='INVESTOR_STORE'));

assert.ok(settings.bindings.some(b=>b.name==='ACQUISITION_STORE'));


import {investorPortal} from '../portal/handler.mjs';
import {spawnSync as checkSyntax} from 'node:child_process';
const oldPortal="async function investorPortal(request,env,ctx,admin){\n const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':\"default-src 'none'; frame-ancestors 'none'\"};\n const reply=(status,data={})=>Response.json(data,{status,headers});\n const url=new URL(request.url);\n if(url.origin!=='https://adexholdings.com'||request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return reply(403);\n if(+request.headers.get('content-length')>(admin?7100000:2048))return reply(413);\n let actor='';\n if(admin){\n  const access=requireAccessIdentity(request,env,{});\n  if(!access.ok)return reply(403);\n  const issuer='https://adexholdings.cloudflareaccess.com';\n  const raw=request.headers.get('cf-access-jwt-assertion')||'';\n  const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));\n  const parse=s=>JSON.parse(new TextDecoder().decode(decode(s)));\n  try{\n   const [head,payload,sig,extra]=raw.split('.'),h=parse(head),p=parse(payload);\n   if(extra!==undefined||h.alg!=='RS256'||p.iss!==issuer||!Array.isArray(p.aud)||!p.aud.includes('bfb83455ec39b284168bab43e8799f32b5123c50925bb0f69456e3c2a56033a4')||!(p.exp>Date.now()/1000)||p.nbf>Date.now()/1000||!p.email||p.email.toLowerCase()!==access.email.toLowerCase())return reply(403);\n   const certs=await (await fetch(issuer+'/cdn-cgi/access/certs',{redirect:'manual',cf:{cacheTtl:300}})).json();\n   const jwk=certs.keys.find(k=>k.kid===h.kid);\n   const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);\n   if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(sig),new TextEncoder().encode(head+'.'+payload)))return reply(403);\n   actor=p.email.toLowerCase();\n  }catch{return reply(403)}\n }\n const body=await request.json().catch(()=>null);\n if(!body||typeof body.action!=='string')return reply(400);\n if(admin&&['compliance','review'].includes(body.action)){\n  const store=env.ACQUISITION_STORE;\n  const ids=['notices','housing','rights','claims','privacy','investors','access'];\n  if(body.action==='review'){\n   if(!ids.includes(body.item)||!['reviewed','open'].includes(body.status))return reply(400);\n   const row={status:body.status,at:Date.now()};\n   await store.put('risk:review:'+body.item,JSON.stringify(row),{expirationTtl:31536000});\n   return reply(200,row);\n  }\n  const scan=await store.get('risk:scan:v1','json');\n  const reviews=Object.fromEntries(await Promise.all(ids.map(async k=>[k,await store.get('risk:review:'+k,'json')])));\n  return reply(200,{scan,reviews});\n }\n if(!admin&&body.action==='verify'&&body.agreement!=='confidential-2027-01')return reply(400);\n const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');\n const session=(request.headers.get('Cookie')||'').match(/(?:^|;\\s*)__Host-adexIR=([a-f0-9]{64})(?:;|$)/)?.[1]||'';\n const fresh=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');\n const code=body.action==='code'?String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0'):String(body.code||'');\n const hash=await sha(String(body.email).trim().toLowerCase()+':'+code+':'+env.BREVO_API_KEY);\n const vault=env.INVESTOR_STORE.get(env.INVESTOR_STORE.idFromName('registry-v1'));\n const input={actor,admin,token:await sha('confidential-2027-01:'+session),newToken:await sha('confidential-2027-01:'+fresh),hash,ip:await sha(request.headers.get('cf-connecting-ip')||'none'),body:{...body,code:undefined}};\n const result=await (await vault.fetch('https://private.local/',{method:'POST',body:JSON.stringify(input)})).json();\n if(!admin&&body.action==='code'){\n  if(result.send)ctx.waitUntil((async()=>{\n   const r=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',redirect:'manual',headers:{'api-key':env.BREVO_API_KEY,'content-type':'application/json'},body:JSON.stringify({sender:{email:env.BREVO_SENDER_EMAIL||env.ALERT_EMAIL,name:'Adex Holdings Trust'},to:[{email:result.send}],subject:'Your Adex investor portal sign-in code',textContent:'Your one-time sign-in code is '+code+'. It expires in 10 minutes. Do not share this code. If you did not request it, you can ignore this email.'})});\n   if(!r.ok)console.warn('Investor sign-in email unavailable',r.status);\n  })());\n  return reply(200,{ok:true});\n }\n if(result.code)return reply(result.code);\n if(!admin&&['verify','logout'].includes(body.action)){\n  const login=body.action==='verify';\n  headers['Set-Cookie']='__Host-adexIR='+(login?fresh:'')+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+(login?1800:0);\n }\n if(result.pdf)return new Response(Uint8Array.from(atob(result.pdf),c=>c.charCodeAt(0)),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename=\"Adex-document.pdf\"'}});\n return reply(200,result);\n}";
const oldCron="async function journeyCron(controller,env,ctx){\n if(controller.cron!=='*/2 * * * *')return scheduled(controller,env,ctx);\n let stage='group';try{\n const count=await adexJourneys().sweep(env.ADEX_KV,async(m,session)=>{\n   stage=\"config\";if(!env.ALERT_EMAIL||!env.BREVO_API_KEY)throw Error('Summary delivery unavailable');\n   stage=\"request\";const response=await fetch('https://api.brevo.com/v3/smtp/email',{\n     method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},redirect:'manual',\n     body:JSON.stringify({sender:{email:env.BREVO_SENDER_EMAIL||env.ALERT_EMAIL,name:env.BREVO_SENDER_NAME||'Adex Holdings Trust'},to:[{email:env.ALERT_EMAIL}],subject:m.subject,htmlContent:m.html,textContent:m.text})\n   });\n   stage='HTTP '+response.status;if(!response.ok)throw Error('Summary delivery HTTP '+response.status);\n });\n await env.ADEX_KV.put('journey:health',JSON.stringify({checked:Date.now(),count}),{expirationTtl:86400});\n }catch(e){await env.ADEX_KV.put('journey:health',JSON.stringify({checked:Date.now(),failure:stage,type:e.name}),{expirationTtl:86400});throw e}\n}";
assert.ok(src.includes(oldPortal)&&src.includes(oldCron));
const code=src.replace(oldPortal,()=>investorPortal.toString()).replace(oldCron,()=>journeyCron.toString());
assert.ok(code.includes(investorPortal.toString())&&code.includes(adexJourneys.toString()));
assert.equal(checkSyntax(process.execPath,['--input-type=module','--check'],{input:code}).status,0);
const form=new FormData();
form.set('metadata',JSON.stringify({main_module:'worker.js',compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags,bindings:settings.bindings.map(({name})=>({type:'inherit',name})),annotations:{'workers/message':'Reduce health writes and read free public check results'}}));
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
console.log('Verified projection',hash(code));

