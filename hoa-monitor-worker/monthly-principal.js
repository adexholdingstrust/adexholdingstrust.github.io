import {adexHealth} from '../monitoring/health-data.mjs';
import '../assets/system-health.js';
import '../assets/compliance.js';
import '../monitoring/coverage.js';
import '../monitoring/interest.js';
import '../monitoring/snowball.js';
import {scheduledLoan} from '../monitoring/scheduled-loan.mjs';
import {payoffMonth} from './lancaster.js';
import {localDate} from './snapshots.js';

const properties=[
 [
  "co-townhouse",
  "Hoye Drive",
  "USD"
 ],
 [
  "co-condo",
  "Oxford Place",
  "USD"
 ],
 [
  "ca-sfh-fallbrook",
  "Fallbrook",
  "USD"
 ],
 [
  "lagos-sterling-greenbay-apt7",
  "Sterling Estate · Apt 7",
  "NGN"
 ],
 [
  "lagos-ibudo-wura-house63",
  "Ibudo Wura · House 63",
  "NGN"
 ],
 [
  "pahrump-nv-232",
  "Pahrump",
  "USD"
 ],
 [
  "apache-az-464",
  "Apache County",
  "USD"
 ],
 [
  "navajo-az-10",
  "Navajo County",
  "USD"
 ],
 [
  "elko-nv-10a-1",
  "Elko · 011",
  "USD"
 ],
 [
  "elko-nv-10a-2",
  "Elko · 024",
  "USD"
 ],
 [
  "iron-ut-113",
  "Beryl · Lot 1883",
  "USD"
 ],
 [
  "modena-ut-112",
  "Modena · Lot 3872",
  "USD"
 ],
 [
  "lancaster-ca-253",
  "Lancaster 2 · 253",
  "USD"
 ],
 [
  "lancaster-ca-210",
  "Lancaster 1 · 210",
  "USD"
 ],
 [
  "valencia-nm-rge-1",
  "Rio Grande Estates",
  "USD"
 ],
 [
  "valencia-nm-rancho-215",
  "Rancho Rio Grande",
  "USD"
 ]
];
const monthName=m=>new Date(m+'-01T12:00:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'});
const cash=(value,currency)=>value==null?'Unknown':(value/100).toLocaleString('en-US',{style:'currency',currency});
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export async function monthlyPrincipal(env,now,deliver,preview=false){
 const date=localDate(now,'America/Los_Angeles');
 if(!preview&&date.slice(8)!=='15')return;
 const kv=env.HOA_MONITOR_KV,month=date.slice(0,7),key='loan-report:'+month;
 const sent=await kv.get('monitor:delivery:'+key,'json');
 if(!preview&&sent?.status==='sent')return;
 const previous=new Date(month+'-15T14:15:00Z');
 previous.setUTCMonth(previous.getUTCMonth()-1);
 const prior=await kv.get('monitor:delivery:loan-report:'+previous.toISOString().slice(0,7),'json');
 const since=prior?.status==='sent'?prior.updatedAt:previous.toISOString();
 const inPeriod=stamp=>stamp>since&&stamp<=now.toISOString();
 const [loans,plans]=await Promise.all(['monitor:loan-baseline:v1','monitor:acquisition:v1'].map(k=>kv.get(k,'json')));
 if(!loans||!plans)throw Error('Loan sources unavailable');
 const projected={};
 const rows=await Promise.all(properties.map(async ([id,name,currency])=>{
  const state=await kv.get('monitor:milestones:'+id,'json');
  const p=scheduledLoan({...plans[id],...loans[id],...state},date);
  projected[id]=p;
  const balance=p.paidOn?0:Number.isFinite(p.principal)?Math.round(p.principal*100):null;
  const regular=p.regular.filter(e=>e.date>previous.toISOString().slice(0,10)&&e.date<=date).reduce((s,e)=>s+e.principal,0);
  const extra=(p.extras||[]).reduce((s,e)=>s+(inPeriod(e.recordedAt)?e.cents:0)-(inPeriod(e.reversedAt)?e.cents:0),0);
  const estimated=payoffMonth({...p,target:null});
  const payoff=p.paidOn?'Paid off':balance===0?'Confirm payoff':p.paused?'Paused':estimated?monthName(estimated):p.target?'Target '+monthName(p.target):'Needs terms';
  const principal=!extra&&!regular&&(!p.nextDue&&!p.paused&&!p.paidOn&&balance!==0)?null:regular+extra;
  const terms=p.paidOn?'':p.fixedPrincipal?'Fixed principal plus declining interest':p.biweekly?'Biweekly debits · monthly principal estimate':p.lender?'Escrow excluded from principal':'';
  return {name,currency,regular,extra,principal,balance,payoff,terms};
 }));
 const title=monthName(month)+' · Loan summary';
 const lines=[title],alerts=[],coverage=[];
 const missing=rows.filter(r=>r.balance===null||r.payoff==='Paused'||r.payoff==='Needs terms');
 if(missing.length)alerts.push('Check loan records for '+missing.map(r=>r.name).join(', ')+'. Estimates may be incomplete.');
 const panel=(heading,body)=>'<div style="margin:20px 0 0;border-top:3px solid #af8843;padding-top:12px"><h2 style="font-size:19px;margin:0 0 10px">'+escape(heading)+'</h2>'+body+'</div>';
 const para=value=>'<p style="margin:8px 0">'+escape(value)+'</p>';
 const note='Scheduled principal is estimated after interest and fees. Extras are entries less reversals since the previous report. Balances exclude unknown loans. No payment or lender confirmation is implied.';
 let html='';
 for(const currency of ['USD','NGN']){
  const group=rows.filter(r=>r.currency===currency),known=group.filter(r=>r.balance!==null);
  const sum=k=>group.reduce((s,r)=>s+(r[k]??0),0);
  const money=n=>cash(n,currency);
  const total=currency+' · Outstanding '+money(known.length?sum('balance'):null)+' · '+known.length+' of '+group.length+' balances';
  const detail=group.some(r=>r.principal!==null)?'Principal '+money(sum('principal'))+' · Scheduled '+money(sum('regular'))+' · Extra '+money(sum('extra')):'Principal unavailable';
  lines.push('',total,detail);
  html+=panel(currency==='USD'?'United States · USD':'Nigeria · NGN','<div style="background:#153749;color:white;padding:16px;border-radius:8px"><strong>'+total+'</strong><br>'+detail+'</div>');
  const paid=[];
  for(const r of group){
   const split=[r.extra?'Scheduled '+money(r.regular)+' / Extra '+money(r.extra):'',r.terms].filter(Boolean).join(' · ');
   lines.push(r.name+' | Principal '+money(r.principal)+' | Balance '+money(r.balance)+' | '+r.payoff+(split?' | '+split:''));
   if(r.payoff==='Paid off'&&!r.principal&&!r.extra){paid.push(r.name);continue}
   html+='<div style="padding:12px 0;border-bottom:1px solid #ced9df"><strong>'+escape(r.name)+'</strong><br>Balance <b>'+money(r.balance)+'</b><br>Principal this period '+money(r.principal)+'<br>Regular schedule · '+escape(r.payoff)+(split?'<br><span style="color:#435d69">'+escape(split)+'</span>':'')+'</div>';
  }
  if(paid.length)html+=para('Paid off · '+paid.join(', '));
 }
 const comparisons=properties.flatMap(([id,name,currency])=>{
  const s=currency==='USD'&&globalThis.adexInterestSavings(projected[id]);
  return s?[{name,...s}]:[];
 });
 if(comparisons.length){
  const usd=v=>cash(v,'USD');
  const title='Biweekly mortgages · Estimated future interest savings';
  const total='Combined savings '+usd(comparisons.reduce((sum,s)=>sum+s.saved,0));
  const details=comparisons.map(({name,base,fast,saved,months})=>name+' · '+usd(saved)+' saved · '+months+' months earlier\nMonthly plan '+usd(base.interest)+' interest through '+monthName(base.end)+' · Biweekly plan '+usd(fast.interest)+' through '+monthName(fast.end));
  const assumption='From current estimated balances, assuming two extra half-payments applied to principal six months apart each year. Actual posting may vary. Extra payments are excluded from balances until recorded.';
  lines.push('',title,total,...details,assumption);
  html+='<div style="border-top:3px solid #b29156;margin:20px 0;padding:14px;background:#f3f7f6"><b>'+title+'</b><h2>'+total+'</h2>'+details.map(d=>'<p>'+escape(d).replace('\n','<br>')+'</p>').join('')+'<small>'+assumption+'</small></div>';
 }
 const plan=globalThis.adexSnowball(projected,date);
 if(plan){
  const section=['Land debt snowball · Forecast only'];
  const usd=n=>cash(n,'USD');
  const name=id=>properties.find(r=>r[0]===id)[1];
  if(plan.blocked)alerts.push("Land payoff forecast unavailable. Check loan terms and paused entries.");
  if(plan.blocked)section.push('Review paused loans, interest or missing terms in Finance.');
  else if(!plan.months.length)section.push('Confirm final payoffs with the sellers.');
  else{
   section.push('Monthly budget '+usd(plan.budget)+' including '+usd(plan.extra)+' extra · Projected finish '+monthName(plan.end));
   const next=plan.months[0];
   for(const [id,value] of Object.entries(next.allocations))section.push(monthName(next.month)+' · Additional principal suggested for '+name(id)+' · '+usd(value));
   for(const l of plan.loans.filter(l=>l.start)){
    if(l.gap>0)alerts.push(name(l.id)+' · '+usd(l.gap)+' projected balance at the '+monthName(l.p.target)+' payoff goal. Current plan ends '+monthName(l.end)+'. Review extra principal or adjust the goal.');
    section.push(name(l.id)+' · '+monthName(l.end)+(l.gap?' · '+usd(l.gap)+' short of '+monthName(l.p.target)+' goal':''));
    if(l.p.nextDue?.startsWith(month))section.push('Upcoming '+l.p.nextDue+' · '+name(l.id)+' · '+usd(Math.min(l.start+l.fee,l.gross))+(l.p.autopay?' autopay':''));
   }
   section.push('Smallest balance first after minimums. Included taxes stay reserved. Record extra payments separately.');
  }
  lines.push('',...section);
  html+='<div style="border-top:3px solid #b29156;margin-top:20px">'+section.map((v,i)=>i?'<p>'+escape(v)+'</p>':'<h3>'+escape(v)+'</h3>').join('')+'</div>';
 }
 try{
  const snapshot=await kv.get('monitor:coverage:v1','json');
  const fresh=snapshot?.inputs&&now.getTime()-snapshot.at<48*3600000;
  const sections=[];
  for(const unit of ['USD','NGN']){
   if(!fresh&&unit==='USD'){alerts.push('U.S. budget data is stale or missing. Refresh Finance before relying on the forecast.');sections.push('USD · Budget data unavailable or over 48 hours old.');continue}
   const result=globalThis.adexCoverage(projected,fresh?snapshot.inputs:{},date,unit);
   if(!result||result.unavailable)alerts.push(unit+' · Coverage unavailable. Check rent and payment details.');
   else{
    if(result.support?.net<0)alerts.unshift('After '+result.support.paydays.length+' expected checks, plan for a '+cash(-result.support.net,unit)+' gap in '+monthName(result.month)+'. This assumes rent arrives on time.');
    else if(result.support&&result.net<0)alerts.unshift('Rent alone falls short by '+cash(-result.net,unit)+'. Expected supplemental pay covers this gap.');
    else if(result.net<0)alerts.unshift(unit+' · Plan for a '+cash(-result.net,unit)+' funding gap in '+monthName(result.month)+'. Rent covers '+(100*result.ratio).toFixed(1)+'% of planned costs, including extra land payments where applicable.');
    if(result.incomplete)alerts.push(unit+' · '+result.incomplete+' properties have missing cost fields. Check reserves, taxes and recurring expenses.');
   }
   sections.push(unit+' · Rental coverage',...globalThis.adexCoverageLines(result,unit));
  }
  lines.push('','Financial independence',...sections);
  coverage.push(panel('Financial independence',sections.map(v=>v.endsWith('Rental coverage')||v==='With supplemental income'?'<h3 style="background:#e4f0ee;padding:10px;font-size:16px">'+escape(v)+'</h3>':para(v)).join('')));
 }catch{
  alerts.push('Forecast unavailable. Check Finance before using the estimates.');lines.push('Financial independence forecast unavailable.');
  html+='<p>Financial independence forecast unavailable.</p>';
 }
 const heading=alerts.length?'Review this month':'No flags in the available estimates';
 const banner=preview?'TEST · Partial period through '+date:'Monthly portfolio review';
 const forecast=coverage.length?lines.splice(lines.indexOf('Financial independence')-1):[];
 lines.splice(1,0,banner,heading,...alerts,...forecast);
 html='<div style="background:#eff3f5;padding:12px 4px"><div style="max-width:640px;margin:auto;background:white;font:15px/1.5 Arial,sans-serif;color:#163343;overflow-wrap:anywhere"><div style="background:#153749;color:white;padding:20px;border-bottom:4px solid #bf9a59"><img width="50" alt="Adex" src="https://adexholdings.com/assets/logo.png"><br>Adex Holdings Trust · '+banner+'<h1 style="font-size:23px;margin:6px 0">'+title+'</h1></div><div style="padding:16px"><div style="padding:14px;background:#fff5df;color:#533709"><strong>'+heading+'</strong>'+alerts.map(para).join('')+para('These are planning estimates. They do not indicate missed payments.')+'</div>'+coverage.join('')+panel('Loan balances and principal',para('Principal covers the period since the previous report. Zero can mean no payment has been recorded yet. Payoff dates below exclude future optional extra payments.'))+html+'</div><div style="padding:16px;background:#edf3f6">';
 const riskURL='https://adexholdings.com/admin.html#compliance';
 let reviewLines;
 try{
  const keys=globalThis.adexRisk(null).tasks.map(t=>t.id);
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
  const scan=env.HOA_INGEST_SECRET?await publicRiskScan():null;
  const reviews=Object.fromEntries(await Promise.all(keys.map(async k=>[k,await kv.get('risk:review:'+k,'json')])));
  reviewLines=globalThis.adexRisk(scan,reviews,now.getTime()).lines;
 }catch{reviewLines=['Review data unavailable. Check the admin dashboard.']}
 lines.push('','Compliance and risk',...reviewLines,riskURL);
 html+=panel('Compliance and risk',reviewLines.map(para).join('')+'<a style="color:#164e6a" href="'+riskURL+'">Open private review checklist</a>');
 const healthURL='https://adexholdings.com/admin.html#system-health';
 const healthLines=[];
 try{
  const summary=await kv.get('monitor:health','json');
  if(summary?.lastScheduledAt)healthLines.push('Last scheduled review · '+summary.lastScheduledAt+' · '+summary.checked+' checked, '+summary.missing+' missing, '+summary.failed+' failed');
  if(env.ADEX_DATA)healthLines.push(...globalThis.adexSystem.details(await adexHealth(env.ADEX_DATA)));
  if(env.HOA_INGEST_SECRET){
   for(const r of await globalThis.adexSystem.check())healthLines.push(r.label+' · '+r.status+(Number.isFinite(r.at)?' · '+new Date(r.at).toISOString().slice(0,10):''));
  }
 }catch{healthLines.push('Unable to check monitoring records.')}
 if(!healthLines.length)healthLines.push('No recent health report available.');
 healthLines.push('Email checks may suppress duplicate tests. Verify delivery in your inbox.');
 lines.push('','System health',...healthLines,healthURL);
 html+=panel('System health',healthLines.map(para).join('')+'<a style="color:#164e6a" href="'+healthURL+'">Review system health</a>');
 const period='Through '+date+' · Since '+previous.toISOString().slice(0,10);
 const url='https://adexholdings.com/finance.html';
 lines.push('',period,note,url);
 html+='<p style="color:#516571;line-height:1.5">'+period+'<br>'+note+'</p><a href="'+url+'" style="color:#166353">Open Finance dashboard</a></div></div></div>';
 return deliver(env,key,{subject:(preview?'[TEST] ':'')+title+' | Adex Holdings',text:lines.join('\n'),html},now);
}
