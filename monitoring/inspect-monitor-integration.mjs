/* Read-only account-scoped integration inspection. Never output Worker source or secret values. */
const account='8956c5a630c91f81296ffb3e8f9a7532';
const token=process.env.CLOUDFLARE_API_TOKEN;
if(!token)throw Error('Cloudflare token unavailable');
async function get(path){const r=await fetch('https://api.cloudflare.com/client/v4'+path,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(25000)});if(!r.ok)return {httpStatus:r.status};const d=await r.json();return d.success?d.result:{httpStatus:r.status,success:false};}
const settings=await get(`/accounts/${account}/workers/scripts/adex-trust-security/settings`);
console.log(JSON.stringify({productionBindings:Array.isArray(settings.bindings)?settings.bindings.map(b=>({name:b.name,type:b.type})):{httpStatus:settings.httpStatus||null}}));
const org=await get(`/accounts/${account}/access/organizations`);
console.log(JSON.stringify({accessOrganization:typeof org.auth_domain==='string'&&/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(org.auth_domain)?org.auth_domain:{httpStatus:org.httpStatus||null}}));
const apps=await get(`/accounts/${account}/access/apps?per_page=100`);
console.log(JSON.stringify({accessApps:Array.isArray(apps)?apps.filter(a=>String(a.domain||'').startsWith('adexholdings.com')||String(a.domain||'').startsWith('www.adexholdings.com')).map(a=>({id:a.id,domain:a.domain,aud:a.aud,type:a.type})):{httpStatus:apps.httpStatus||null}}));
const zones=await get('/zones?name=adexholdings.com&per_page=20');
const matching=Array.isArray(zones)?zones.filter(z=>z.account?.id===account&&z.name==='adexholdings.com'):[];
console.log(JSON.stringify({zoneAccess:matching.map(z=>({id:z.id,name:z.name})),zoneHttpStatus:zones.httpStatus||null}));
if(matching.length===1){const routes=await get(`/zones/${matching[0].id}/workers/routes`);console.log(JSON.stringify({routes:Array.isArray(routes)?routes.map(r=>({pattern:r.pattern,script:r.script})):{httpStatus:routes.httpStatus||null}}));}

const production=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/adex-trust-security`,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(25000)});
if(production.ok){const source=await production.text();const code=await new Response(source,{headers:{'content-type':production.headers.get('content-type')}}).formData().then(f=>f.get('worker.js')).then(v=>typeof v==='string'?v:v.text());
const ns=settings.bindings?.find(b=>b.name==='ADEX_KV')?.namespace_id;
if(ns){const resp=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/storage/kv/namespaces/'+ns+'/values/journey:health',{headers:{Authorization:'Bearer '+token}}); console.log('Summary check',resp.status,resp.ok?new Date((await resp.json()).checked).toISOString():'unavailable');}

if(ns){
 const base='/accounts/'+account+'/storage/kv/namespaces/'+ns;
 const keys=await get(base+'/keys?prefix=journey%3Aopen%3A');
 const archived=await get(base+'/keys?prefix=journey%3Ahistory%3A');
 if(Array.isArray(keys)&&Array.isArray(archived)){
  const test=keys.filter(k=>k.metadata?.source==='AdexCheck / verification');
  const latest=Math.max(...keys.filter(k=>test.some(e=>e.metadata.s===k.metadata?.s)).map(k=>k.metadata.t));
  console.log('Visitor check',JSON.stringify({testPending:test.length>0,eligible:latest>0?new Date(latest+1800000).toISOString():null,completed:archived.length}));
  for(const row of archived.filter(x=>x.metadata.last>=Date.parse('2026-12-31T17:53:00Z')&&x.metadata.last<Date.parse('2026-12-31T17:56:00Z')).slice(0,5)){
   const r=await fetch('https://api.cloudflare.com/client/v4'+base+'/values/'+encodeURIComponent(row.name),{headers:{Authorization:'Bearer '+token}});
   if(r.ok){const visit=await r.json(); if(visit.source==='AdexCheck / verification')console.log('Test summary accepted',JSON.stringify({events:visit.events.length,listings:visit.events.filter(e=>e.kind.endsWith('viewed')&&e.ms>0).length,active:visit.total>0}));}
  }
 }
}
console.log('Current digest',(await import('node:crypto')).createHash('sha256').update(code).digest('hex'));
const from=new Date(Date.now()-1200000).toISOString(),to=new Date().toISOString();
const query='query($id: String!, $from: Time!, $to: Time!){viewer{accounts(filter:{accountTag:$id}){workersInvocationsAdaptive(limit:30,filter:{scriptName:"adex-trust-security",datetime_geq:$from,datetime_leq:$to}){dimensions{status eventType} sum{requests errors}}}}}';
const analytics=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query,variables:{id:account,from,to}})}).then(x=>x.json());
console.log('Invocation status',JSON.stringify(analytics.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive||analytics.errors?.map(e=>e.message.slice(0,80))));
const domains=[...new Set(source.match(/[a-z0-9-]+\.cloudflareaccess\.com/gi)||[])];console.log(JSON.stringify({productionAccessDomains:domains,signatureVerificationPresent:/crypto\.subtle\.verify|jwtVerify|verifyJwt|verifyJWT|createRemoteJWKSet/.test(source)}));}else console.log(JSON.stringify({productionSourceHttpStatus:production.status}));
const policies=await get(`/accounts/${account}/access/apps/bde4d1da-960f-49dd-9f6b-b1b69228ba26/policies`);
console.log(JSON.stringify({financePolicyMetadata:Array.isArray(policies)?policies.map(p=>({id:p.id,decision:p.decision,includeTypes:(p.include||[]).flatMap(x=>Object.keys(x)),requireTypes:(p.require||[]).flatMap(x=>Object.keys(x)),excludeTypes:(p.exclude||[]).flatMap(x=>Object.keys(x))})):{httpStatus:policies.httpStatus||null}}));
