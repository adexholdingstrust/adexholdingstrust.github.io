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
export async function monthlyPrincipal(env,now,deliver){
 const date=localDate(now,'America/Los_Angeles');
 if(date.slice(8)!=='15')return;
 const kv=env.HOA_MONITOR_KV,month=date.slice(0,7),key='loan-report:'+month;
 const sent=await kv.get('monitor:delivery:'+key,'json');
 if(sent?.status==='sent')return;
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
 const lines=[title];
 const note='Scheduled principal is estimated after interest and fees. Extras are entries less reversals since the previous report. Balances exclude unknown loans. No payment or lender confirmation is implied.';
 let html='<div style="background:#f2f4f6;padding:16px 4px;font:14px Arial;color:#18313e"><div style="max-width:640px;margin:auto;background:white;padding:18px"><img width="58" alt="Adex Holdings Trust" src="https://adexholdings.com/assets/logo.png"><h2 style="border-top:3px solid #b29156;padding-top:18px">'+title+'</h2>';
 for(const currency of ['USD','NGN']){
  const group=rows.filter(r=>r.currency===currency),known=group.filter(r=>r.balance!==null);
  const sum=k=>group.reduce((s,r)=>s+(r[k]??0),0);
  const money=n=>cash(n,currency);
  const total=currency+' · Outstanding '+money(known.length?sum('balance'):null)+' · '+known.length+' of '+group.length+' balances';
  const detail=group.some(r=>r.principal!==null)?'Principal '+money(sum('principal'))+' · Scheduled '+money(sum('regular'))+' · Extra '+money(sum('extra')):'Principal unavailable';
  lines.push('',total,detail);
  html+='<div style="background:#18313e;color:white;padding:14px;margin:18px 0 8px"><b>'+total+'</b><p style="margin:7px 0 0">'+detail+'</p></div><table width="100%" style="border-collapse:collapse;font:13px Arial;color:#18313e"><tr><th align="left">Property</th><th align="right">Principal</th><th align="right">Balance</th><th align="right">Payoff</th></tr>';
  for(const r of group){
   const split=[r.extra?'Scheduled '+money(r.regular)+' / Extra '+money(r.extra):'',r.terms].filter(Boolean).join(' · ');
   lines.push(r.name+' | Principal '+money(r.principal)+' | Balance '+money(r.balance)+' | '+r.payoff+(split?' | '+split:''));
   html+='<tr style="border-bottom:1px solid #dee5e9"><td style="padding:11px 3px">'+escape(r.name)+(split?'<br><small>'+split+'</small>':'')+'</td>'+[money(r.principal),money(r.balance),r.payoff].map(s=>'<td align="right" style="padding:8px 3px">'+s+'</td>').join('')+'</tr>';
  }
  html+='</table>';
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
  if(plan.blocked)section.push('Review paused loans, interest or missing terms in Finance.');
  else if(!plan.months.length)section.push('Confirm final payoffs with the sellers.');
  else{
   section.push('Monthly budget '+usd(plan.budget)+' including '+usd(plan.extra)+' extra · Projected finish '+monthName(plan.end));
   const next=plan.months[0];
   for(const [id,value] of Object.entries(next.allocations))section.push(monthName(next.month)+' · Additional principal suggested for '+name(id)+' · '+usd(value));
   for(const l of plan.loans.filter(l=>l.start)){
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
   if(!fresh&&unit==='USD'){sections.push('USD · Budget data unavailable or over 48 hours old.');continue}
   const result=globalThis.adexCoverage(projected,fresh?snapshot.inputs:{},date,unit);
   sections.push(unit+' · Rental coverage',...globalThis.adexCoverageLines(result,unit));
  }
  lines.push('','Financial independence',...sections);
  html+='<div style="background:#edf6f4;color:#153749;padding:16px;border-left:4px solid #287761;margin-top:18px"><h2>Financial independence</h2>'+sections.map(s=>'<p>'+escape(s)+'</p>').join('')+'</div>';
 }catch{
  lines.push('Financial independence forecast unavailable.');
  html+='<p>Financial independence forecast unavailable.</p>';
 }
 const period='Through '+date+' · Since '+previous.toISOString().slice(0,10);
 const url='https://adexholdings.com/finance.html';
 lines.push('',period,note,url);
 html+='<p style="color:#516571;line-height:1.5">'+period+'<br>'+note+'</p><a href="'+url+'" style="color:#166353">Open Finance dashboard</a></div></div>';
 return deliver(env,key,{subject:title+' | Adex Holdings',text:lines.join('\n'),html},now);
}
