(()=>{
const tasks=[
 ['publish-journeys','KV & valuation checks',36],
 ['county-tax-monitor','County tax collection',26],
 ['hoa-auth-check','HOA collection',26],
 ['monitor-email-acceptance','Email acceptance check',168],
 ['verify-monitor-schedule','Monitor schedule',168],
 ['screen-site','Compliance scan execution',216],
 ['hybrid','D1 saves & backup',6]
];
function describe(runs,now=Date.now()){
 return tasks.map(([file,label,hours])=>{
 const jobs=runs.filter(r=>r.path==='.github/workflows/'+file+'.yml'&&r.head_branch==='main'&&r.status==='completed'&&!['skipped','cancelled'].includes(r.conclusion)&&!(file==='county-tax-monitor'&&r.event==='workflow_dispatch')).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 const r=jobs[0],at=Date.parse(r?.updated_at),last=jobs.find(j=>j.conclusion==='success');
 const status=!r||!Number.isFinite(at)?'Unavailable':r.conclusion!=='success'?'Failed':now-at>hours*3600000?'Stale':'Passed';
 return {label,status,at,pass:Date.parse(last?.updated_at),id:r?.id};
 });
}
async function check(){
 try{
 const r=await fetch('https://api.github.com/repos/adexholdingstrust/adexholdingstrust.github.io/actions/runs?branch=main&per_page=100',{headers:typeof window==='undefined'?{'User-Agent':'Adex-health'}:{},referrerPolicy:'no-referrer',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6000)});
 if(r.ok)return describe((await r.json()).workflow_runs);
 }catch{}
 return describe([]);
}
function quota(q,now=Date.now()){
 if(!q||!Number.isFinite(q.at)||q.day!==new Date(now).toISOString().slice(0,10)||now-q.at>4*3600000)return ['Waiting for current usage figures.'];
 const lines=['Estimated daily usage · '+new Date(q.at).toISOString().slice(0,16).replace('T',' ')+' UTC'];
 for(const [field,name,max] of [['kvWrites','KV writes',1000],['kvLists','KV lists',1000],['kvReads','KV reads',100000],['kvDeletes','KV deletes',1000],['d1Writes','D1 rows written',100000],['d1Reads','D1 rows read',5000000]]){
  const n=q[field],p=100*n/max;
  lines.push(name+' · '+(Number.isFinite(n)?n.toLocaleString('en-US')+' / '+max.toLocaleString('en-US')+' · '+p.toFixed(1)+'% · '+(p>=90?'Critical':p>=80?'Warning':p>=60?'Advisory':'Normal'):'Unavailable'));
 }
 return lines;
}
function details(snapshot){
 if(!snapshot)return ['Private health data unavailable.'];
 const fmt=t=>t?new Date(t).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Los_Angeles'})+' PT':'No record';
 return ['Last verified D1 copy · '+fmt(snapshot.backup)+(!snapshot.backup||Date.now()-snapshot.backup>4*3600000?' · Check failed':''),'Last finance write or import · '+fmt(snapshot.finance),'Visitor service · '+fmt(snapshot.journey?.checked)+(!snapshot.journey?.checked||snapshot.journey.failure||Date.now()-snapshot.journey.checked>75*60000?' · Check failed':''),'Latest accepted monitoring email · '+fmt(snapshot.email),'Recorded email failures in 24 hours · '+snapshot.failed,...quota(snapshot.quota)];
}
globalThis.adexSystem={describe,check,quota,details};
if(typeof document==='undefined')return;
const el=id=>document.getElementById(id);
const date=t=>Number.isFinite(t)?new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles',timeZoneName:'short'}):'Unavailable';
const item=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
async function refresh(){
 const button=el('healthRefresh'),out=el('healthCards'),msg=el('healthStatus');
 button.disabled=true;msg.textContent='Checking recent activity…';
 const [results,snapshot]=await Promise.all([check(),fetch('/api/admin/investors',{method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'systemHealth'})}).then(r=>r.ok?r.json():null).catch(()=>null)]);
 const extra=el('healthUsage');
 extra.replaceChildren();
 for(const line of details(snapshot)){
   const row=item('p',line);
   if(/Critical|Warning|Check failed/.test(line))row.style.cssText='color:#97261d;font-weight:700';
   extra.append(row);
 }
 out.replaceChildren();
 for(const row of results){
 const card=item('article',''),status=item('p',row.status);
 status.style.cssText='font-size:1.15rem;font-weight:700;color:'+({Passed:'#086344',Failed:'#992427',Stale:'#804400',Unavailable:'#374d59'})[row.status];
 card.append(item('strong',row.label),status,item('p','Checked · '+date(row.at)));
 if(row.status!=='Passed')card.append(item('p','Last pass · '+date(row.pass)));
 if(Number.isSafeInteger(row.id)){const a=item('a','View run');a.href='https://github.com/adexholdingstrust/adexholdingstrust.github.io/actions/runs/'+row.id;a.rel='noreferrer';card.append(a)}
 out.append(card);
 }
 const issues=results.filter(r=>r.status!=='Passed').length;
 msg.textContent=!snapshot?'Private metrics unavailable. Check your session.':details(snapshot).some(l=>/Critical|Warning|Check failed/.test(l))?'Usage or service alert. Check the details below.':issues?issues+' checks need attention or verification.':'All recent workflow checks passed.';
 button.disabled=false;
}
el('healthRefresh').onclick=refresh;refresh();
})();