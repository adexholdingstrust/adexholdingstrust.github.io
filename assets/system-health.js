(()=>{
const tasks=[
 ['publish-journeys','Storage & visitor checks',36],
 ['county-tax-monitor','County tax collection',26],
 ['hoa-auth-check','HOA collection',26],
 ['monitor-email-acceptance','Email acceptance check',168],
 ['verify-monitor-schedule','Monitor schedule',168],
 ['screen-site','Compliance scan execution',216],
 ['hybrid','D1 readiness',168]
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
globalThis.adexSystem={describe,check};
if(typeof document==='undefined')return;
const el=id=>document.getElementById(id);
const date=t=>Number.isFinite(t)?new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles',timeZoneName:'short'}):'Unavailable';
const item=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
async function refresh(){
 const button=el('healthRefresh'),out=el('healthCards'),msg=el('healthStatus');
 button.disabled=true;msg.textContent='Checking recent activity…';
 const results=await check();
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
 msg.textContent=issues?issues+' checks need attention or verification.':'All recent workflow checks passed.';
 button.disabled=false;
}
el('healthRefresh').onclick=refresh;refresh();
})();