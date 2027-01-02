import {adexHealth} from '../monitoring/health-data.mjs';
export async function investorPortal(request,env,ctx,admin){
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
 const reply=(status,data={})=>Response.json(data,{status,headers});
 const url=new URL(request.url);
 if(url.origin!=='https://adexholdings.com'||request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return reply(403);
 if(+request.headers.get('content-length')>(admin?7100000:2048))return reply(413);
 let actor='';
 if(admin){
  const access=requireAccessIdentity(request,env,{});
  if(!access.ok)return reply(403);
  const issuer='https://adexholdings.cloudflareaccess.com';
  const raw=request.headers.get('cf-access-jwt-assertion')||'';
  const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const parse=s=>JSON.parse(new TextDecoder().decode(decode(s)));
  try{
   const [head,payload,sig,extra]=raw.split('.'),h=parse(head),p=parse(payload);
   if(extra!==undefined||h.alg!=='RS256'||p.iss!==issuer||!Array.isArray(p.aud)||!p.aud.includes('bfb83455ec39b284168bab43e8799f32b5123c50925bb0f69456e3c2a56033a4')||!(p.exp>Date.now()/1000)||p.nbf>Date.now()/1000||!p.email||p.email.toLowerCase()!==access.email.toLowerCase())return reply(403);
   const certs=await (await fetch(issuer+'/cdn-cgi/access/certs',{redirect:'manual',cf:{cacheTtl:300}})).json();
   const jwk=certs.keys.find(k=>k.kid===h.kid);
   const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
   if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(sig),new TextEncoder().encode(head+'.'+payload)))return reply(403);
   actor=p.email.toLowerCase();
  }catch{return reply(403)}
 }
 const body=await request.json().catch(()=>null);
 if(!body||typeof body.action!=='string')return reply(400);
 if(admin&&body.action==='systemHealth')return reply(200,await adexHealth(env.ADEX_DATA));
 if(admin&&['compliance','review'].includes(body.action)){
  const store=env.ACQUISITION_STORE;
  const ids=['notices','housing','rights','claims','privacy','investors','access'];
  if(body.action==='review'){
   if(!ids.includes(body.item)||!['reviewed','open'].includes(body.status))return reply(400);
   const row={status:body.status,at:Date.now()};
   await store.put('risk:review:'+body.item,JSON.stringify(row),{expirationTtl:31536000});
   return reply(200,row);
  }
  async function publicRiskScan(){
 const base='https://api.github.com/repos/adexholdingstrust/adexholdingstrust.github.io/actions/';
 async function get(path){
  const r=await fetch(base+path,{headers:{'User-Agent':'Adex-public-checks','Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(6500),redirect:'error',cf:{cacheTtl:300}});
  if(!r.ok)throw Error('Public scan unavailable');
  return r.json();
 }
 try{
  const runs=await get('workflows/screen-site.yml/runs?branch=main&status=completed&per_page=3');
  const run=runs.workflow_runs.find(r=>r.head_branch==='main'&&['push','schedule','workflow_dispatch'].includes(r.event));
  if(!run||run.conclusion!=='success')return null;
  const jobs=await get('runs/'+run.id+'/jobs');
  const summary=jobs.jobs.find(j=>j.name.startsWith('Results ')&&j.conclusion==='success');
  if(!summary||!/^Results [01]{5}$/.test(summary.name))return null;
  const keys=['consent','links','access','claims','policy'];
  const issues=['Check analytics blocking and withdrawal','Review contact and notice links','Review labels, contrast and mobile layout','Verify prices and promotional claims','Review legal statements and agreement'];
  const checks=Object.fromEntries(keys.map((k,i)=>[k,summary.name[8+i]==='1'?[issues[i]]:[]]));
  return {checks,at:Date.parse(run.run_started_at),run:run.id};
 }catch{return null}
}
  const scan=await publicRiskScan();
  const reviews=Object.fromEntries(await Promise.all(ids.map(async k=>[k,await store.get('risk:review:'+k,'json')])));
  return reply(200,{scan,reviews});
 }
 if(!admin&&body.action==='verify'&&body.agreement!=='confidential-2027-01')return reply(400);
 const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
 const session=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-adexIR=([a-f0-9]{64})(?:;|$)/)?.[1]||'';
 const fresh=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
 const code=body.action==='code'?String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0'):String(body.code||'');
 const hash=await sha(String(body.email).trim().toLowerCase()+':'+code+':'+env.BREVO_API_KEY);
 const vault=env.INVESTOR_STORE.get(env.INVESTOR_STORE.idFromName('registry-v1'));
 const input={actor,admin,token:await sha('confidential-2027-01:'+session),newToken:await sha('confidential-2027-01:'+fresh),hash,ip:await sha(request.headers.get('cf-connecting-ip')||'none'),body:{...body,code:undefined}};
 const result=await (await vault.fetch('https://private.local/',{method:'POST',body:JSON.stringify(input)})).json();
 if(!admin&&body.action==='code'){
  if(result.send)ctx.waitUntil((async()=>{
   const r=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',redirect:'manual',headers:{'api-key':env.BREVO_API_KEY,'content-type':'application/json'},body:JSON.stringify({sender:{email:env.BREVO_SENDER_EMAIL||env.ALERT_EMAIL,name:'Adex Holdings Trust'},to:[{email:result.send}],subject:'Your Adex investor portal sign-in code',textContent:'Your one-time sign-in code is '+code+'. It expires in 10 minutes. Do not share this code. If you did not request it, you can ignore this email.'})});
   if(!r.ok)console.warn('Investor sign-in email unavailable',r.status);
  })());
  return reply(200,{ok:true});
 }
 if(result.code)return reply(result.code);
 if(!admin&&['verify','logout'].includes(body.action)){
  const login=body.action==='verify';
  headers['Set-Cookie']='__Host-adexIR='+(login?fresh:'')+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+(login?1800:0);
 }
 if(result.pdf)return new Response(Uint8Array.from(atob(result.pdf),c=>c.charCodeAt(0)),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="Adex-document.pdf"'}});
 return reply(200,result);
}
