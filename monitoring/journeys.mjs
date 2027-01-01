export function adexJourneys(){
 const idle=1800000, retention=30*86400;
 const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(v);
 const allowed=req=>['https://adexholdings.com','https://www.adexholdings.com'].includes(req.headers.get('Origin'))&&req.headers.get('Sec-GPC')!=='1';
 const duration=n=>n===0?'Unmeasured':n<1000?'Under 1s':`${Math.floor(n/60000)}m ${Math.floor(n/1000)%60}s`;
 const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const date=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);
 async function record(kv,req,j,body,notice,now=Date.now()){
   if(!allowed(req)||!j||!uuid(j.id)||!uuid(j.session)||!uuid(j.token))return;
   const ua=req.headers.get('User-Agent')||'';
   const device=/iPad|Tablet/i.test(ua)?'Tablet':/Mobile|Android/i.test(ua)?'Mobile':'Desktop';
   const browser=/Edg/.test(ua)?'Edge':/Firefox|FxiOS/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'Other';
   const e={v:j.id,s:j.session,p:j.token,t:now};
   if(j.permission?.choice==='allow'&&j.permission.version==='2027-01'&&Number.isSafeInteger(j.permission.at))e.consent={at:j.permission.at,version:'2027-01',choice:'allow'};
   if(body){
     if(!notice)return;
     const parts=notice.subject.split(' | ');
     Object.assign(e,{kind:parts[0],label:parts.slice(1,-1).join(' | ').slice(0,160),
       source:typeof j.source==='string'&&/^[a-z0-9. /_-]{1,152}$/i.test(j.source)?j.source:'Direct or unavailable',
       device:device+' · '+browser,place:[req.cf?.city,req.cf?.region,req.cf?.country].filter(Boolean).join(', ').slice(0,80)});
   }else{
     if(!Number.isSafeInteger(j.ms)||j.ms<1||j.ms>86400000)return;
     e.ms=j.ms;
   }
   await kv.put('journey:open:'+j.session+':'+crypto.randomUUID(),'1',{metadata:e,expirationTtl:172800});
 }
 async function list(kv,prefix){
   let cursor,keys=[];
   do{
     const r=await kv.list({prefix,cursor});
     keys.push(...r.keys);
     cursor=r.list_complete?null:r.cursor;
   }while(cursor);
   return keys;
 }
 function group(keys){
   const by=new Map();
   for(const {name,metadata:e} of keys){
     if(!e)continue;
     const k=e.v+':'+e.s;
     if(!by.has(k))by.set(k,{v:e.v,s:e.s,keys:[],events:[],last:0});
     const x=by.get(k);
     x.last=Math.max(x.last,e.t);x.keys.push(name);x.events.push(e);
   }
   for(const x of by.values()){
     const times=new Map();
     for(const e of x.events)if(e.ms)times.set(e.p,Math.max(times.get(e.p)||0,e.ms));
     x.events=x.events.filter(e=>e.kind).sort((a,b)=>a.t-b.t);
     const first=x.events[0]; if(!first)continue;
     Object.assign(x,{start:first.t,source:first.source,place:first.place,device:first.device,total:0});
     x.events=x.events.map(({kind,label,t,p})=>{
       const ms=/viewed$|Website visit/.test(kind)?Math.min(times.get(p)||0,Math.max(0,x.last-t+5000)):0;
       times.delete(/viewed$|Website visit/.test(kind)?p:'');
       x.total+=ms;
       return {kind,label,t,ms};
     });
   }
   return [...by.values()];
 }
 function summary(x,prior){
   const label='ADEX-'+x.v.slice(0,8).toUpperCase();
   const subject=`Visitor summary | ${label} | ${prior?'Returning':'New'} | Adex`;
   const header=[`${date(x.start)} · ${x.place||'Location unavailable'}`,`${x.device} · ${x.source}`,`${prior} previous visits in 30 days`];
   const totals=new Map();
   for(const e of x.events)if(e.kind.endsWith('viewed')&&e.ms)totals.set(e.label,(totals.get(e.label)||0)+e.ms);
   const top=[...totals].sort((a,b)=>b[1]-a[1])[0];
   if(top)header.push('Most active time: '+top[0]+' · '+duration(top[1]));
   const lines=x.events.map(e=>[e.kind,e.label,e.ms?duration(e.ms):/viewed$|Website visit/.test(e.kind)?'Unmeasured':''].filter(Boolean).join(' · '));
   const link='https://adexholdings.com/admin.html#visits';
   const text=[subject,...header,'Active time '+duration(x.total),...lines,link].join('\n');
   const html=`<div style="background:#f3f5f6;padding:18px 8px;font:15px Arial,sans-serif;color:#182c39"><div style="max-width:580px;margin:auto;background:white;border:1px solid #d8dfe3"><div style="border-bottom:3px solid #b29156;padding:18px 24px"><img src="https://adexholdings.com/assets/logo.png" alt="Adex" width="68" height="68"></div><div style="padding:22px"><strong>${label} · ${prior?'Returning':'New'} visitor</strong><h1 style="font-size:26px">${duration(x.total)} active</h1>${header.map(h=>`<p>${escape(h)}</p>`).join('')}<h2 style="font-size:18px">Visit history</h2>${lines.slice(0,60).map(l=>`<p style="padding:10px 0;margin:0;border-top:1px solid #eee">${escape(l)}</p>`).join('')}<p><a href="${link}">View visitor dashboard</a></p></div></div></div>`;
   return {subject,html,text};
 }
 const archiveKey=x=>'journey:history:'+x.v+':'+x.s;
 async function sweep(kv,send,now=Date.now()){
   const all=group(await list(kv,'journey:open:'));
   let n=0;
   for(const x of all.sort((a,b)=>a.last-b.last)){
     if(now-x.last<idle||n>=15)continue;
     const {keys,...row}=x;
     const key=archiveKey(x);
     if(row.start&&!await kv.get(key)){
       const prior=(await list(kv,'journey:history:'+row.v+':')).filter(k=>k.metadata.last<row.start).length;
       await send(summary(row,prior),row.s);
       await kv.put(key,JSON.stringify(row),{expirationTtl:retention,metadata:{last:row.last}});
     }
     for(let i=0;i<keys.length;i+=20)await Promise.all(keys.slice(i,i+20).map(k=>kv.delete(k)));
     n++;
   }
   return n;
 }
 async function report(kv){
   const pending=group(await list(kv,'journey:open:')).filter(x=>x.start);
   const history=(await list(kv,'journey:history:')).sort((a,b)=>b.metadata.last-a.metadata.last);
   const result=new Map();
   for(const {keys,...row} of pending)result.set(row.s,row);
   for(let i=0;i<Math.min(history.length,300);i+=20){
     const rows=await Promise.all(history.slice(i,i+20).map(k=>kv.get(k.name,'json')));
     for(const row of rows)if(row)result.set(row.s,{...row,closed:true});
   }
   return {truncated:history.length>300,visits:[...result.values()].sort((a,b)=>b.last-a.last).map(({v,s,...row})=>({...row,visitor:'ADEX-'+v.slice(0,8).toUpperCase()}))};
 }
 return {record,sweep,report,summary,group,allowed};
}
export async function journeyCron(controller,env,ctx){
 if(controller.cron!=='*/2 * * * *')return scheduled(controller,env,ctx);
 let stage='group';try{
 const count=await adexJourneys().sweep(env.ADEX_KV,async(m,session)=>{
   stage="config";if(!env.ALERT_EMAIL||!env.BREVO_API_KEY)throw Error('Summary delivery unavailable');
   stage="request";const response=await fetch('https://api.brevo.com/v3/smtp/email',{
     method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},redirect:'manual',
     body:JSON.stringify({sender:{email:env.BREVO_SENDER_EMAIL||env.ALERT_EMAIL,name:env.BREVO_SENDER_NAME||'Adex Holdings Trust'},to:[{email:env.ALERT_EMAIL}],subject:m.subject,htmlContent:m.html,textContent:m.text})
   });
   stage='HTTP '+response.status;if(!response.ok)throw Error('Summary delivery HTTP '+response.status);
 });
 if(count||new Date(controller.scheduledTime).getUTCMinutes()%30===0)await env.ADEX_KV.put('journey:health',JSON.stringify({checked:Date.now(),count}),{expirationTtl:86400});
 }catch(e){await env.ADEX_KV.put('journey:health',JSON.stringify({checked:Date.now(),failure:stage,type:e.name}),{expirationTtl:86400});throw e}
}
export function assemble(src,engine,cron){
 const replace=(a,b)=>{
   if(src.split(a).length!==2)throw Error('Worker contract changed at '+a.slice(0,28));
   src=src.replace(a,()=>b);
 };
 replace('export default {','export default {\n  scheduled:journeyCron,');
 const admin=src.lastIndexOf('/admin/events');
 const gate=src.indexOf('const eventsRaw',admin);
 if(gate<0||gate-admin>400||!src.slice(admin,gate).includes('requireAccessIdentity')||!src.slice(admin,gate).includes('return access.res'))throw Error('Admin gate changed');
 src=src.slice(0,gate)+`if(url.searchParams.get('report')==='visits'){
   const visits=await adexJourneys().report(env.ADEX_KV);
   const health=await env.ADEX_KV.get('journey:health','json');
   return Response.json({...visits,health},{headers:{'Cache-Control':'private, no-store'}});
 }
 `+src.slice(gate);
 const track=src.lastIndexOf('track-public'),start=src.lastIndexOf('if (',track);
 if(start<0||track-start>55)throw Error('Route changed');
 src=src.slice(0,start)+`if(url.pathname==='/visit-time' && request.method==='POST'){
   if(adexJourneys().allowed(request)&&!isLikelyBot(request)&&Number(request.headers.get('content-length'))<=1200){
     const j=await request.json().catch(()=>null);
     if(j && await rateLimit(env,'journey-clock:'+request.headers.get('CF-Connecting-IP'),40,60))await adexJourneys().record(env.ADEX_KV,request,j,null,null);
   }
   return new Response(null,{status:204});
 }
 `+src.slice(start);
 const marker="const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode([event.ip,event.ua]";
 replace(marker,`try{await adexJourneys().record(env.ADEX_KV,request,body.journey,body,notice)}catch{console.warn('Journey update failed')}
      `+marker);
 replace("const key = 'activity:' + visitor", "const key = 'activity:' + (/^[a-f0-9-]{36}$/.test(body.journey?.id||'') ? body.journey.id : visitor)");
 return src+'\n'+engine.toString()+'\n'+cron.toString()+'\n';
}
