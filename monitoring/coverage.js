// Monthly budgets in cents. The dashboard and the scheduled report share this projection.
globalThis.adexCoverage=function(plans,inputs,date,unit){
 const cents=n=>Math.round((Number(n)||0)*100);
 const current=date.slice(0,7),cursor=new Date(current+'-01T12:00:00Z');
 const subset=Object.entries(plans).filter(([id])=>id.startsWith('lagos-')===(unit==='NGN'));
 if(!subset.length)return null;
 const snow=globalThis.adexSnowball(Object.fromEntries(subset),date);
 let rent=0,missing=0,incomplete=0,blocked=!!snow?.blocked,homes=0;
 const assets=subset.map(([id,p])=>{
  const home=/^(co-|ca-|lagos-)/.test(id),r=inputs[id]||{};
  if(home){
   homes++;
   const monthly=p.annualRent&&p.rentStart<=current?p.annualRent/12:r.rent;
   if(!Number.isFinite(monthly))missing++;
   else rent+=cents(monthly);
  }
  const balance=p.paidOn?0:cents(p.principal);
  if(!p.paidOn&&(!Number.isFinite(p.principal)||balance&&(p.paused||!p.nextMonth||!Number.isFinite(p.apr)||!(p.monthly>(p.fee||0)))))blocked=true;
  const reserve=home?cents(p.fee):cents(p.taxIncluded);
  if(p.otherMonthly==null&&((home&&(r.maintenance==null||r.managementFee==null||r.hoa==null))||(!home&&r.tax==null&&!reserve)))incomplete++;
  const tax=home&&reserve?reserve:Math.max(reserve,Math.round(cents(r.tax)/12));
  const other=cents(r.hoa)+cents(r.managementFee)+cents(r.maintenance)+cents(p.otherMonthly);
  const payoff=snow?.loans?.find(l=>l.id===id)?.end;
  return {p,home,balance,reserve,tax,other,payoff};
 });
 if(!homes||missing||blocked)return {unavailable:true,missing,blocked};
 const months=[];
 for(let i=0;i<=600;i++){
  const m=cursor.toISOString().slice(0,7);
  let escrow=0,operating=0,loans=0,land=0;
  for(const a of assets){
   const {p,home,other,reserve,tax,payoff}=a;
   const seller=p.payer==='seller'&&!p.taxOn&&!p.paidOn&&(!payoff||m<=payoff);
   operating+=other+(seller?0:tax);
   if(p.snowball&&snow)continue;
   if(!a.balance||m<p.nextMonth)continue;
   const interest=Math.round(a.balance*p.apr/1200);
   const principal=Math.min(a.balance,p.fixedPrincipal?cents(p.fixedPrincipal):cents(p.monthly)-cents(p.fee)-interest);
   if(principal<=0)return {unavailable:true,blocked:true};
   const cost=principal+interest+cents(p.fee)-reserve;
   a.balance-=principal;
   if(home){
    escrow+=reserve;
    loans+=cost+Math.round(cents(p.biweekly)/6);
    if(p.biweekly&&[6,12].includes(cursor.getUTCMonth()+1))a.balance=Math.max(0,a.balance-cents(p.biweekly));
   }else land+=cost;
  }
  if(snow?.end&&m<=snow.end){
   const row=snow.months.find(x=>x.month===m);
   if(row){
    const before=snow.months[snow.months.indexOf(row)-1]?.balance??snow.balance;
    const fees=snow.loans.reduce((s,l)=>s+(l.end&&m<=l.end?l.fee-l.tax:0),0);
    land+=before-row.balance+fees;
   }
  }
  if(i){
   const cost=loans+land+operating;
   months.push({month:m,cost,escrow,operating,loans,land,net:rent-cost});
  }
  cursor.setUTCMonth(cursor.getUTCMonth()+1);
 }
 const lastGap=months.findLastIndex(x=>x.net<0);
 const first=rent>0&&lastGap<months.length-12?months[lastGap+1]:null;
 const start=months[0];
 const source=unit==='USD'&&assets.find(a=>a.p.portfolioIncome)?.p.portfolioIncome;
 let support=null;
 if(source&&Number.isSafeInteger(source.netCents)&&source.netCents>0&&Number.isFinite(Date.parse(source.anchor))){
  const step=14*86400000,anchor=Date.parse(source.anchor);
  function dates(month){
   const begin=Date.parse(month+'-01'),list=[];
   for(let d=anchor+Math.ceil((begin-anchor)/step)*step;new Date(d).toISOString().startsWith(month);d+=step)list.push(new Date(d).toISOString().slice(0,10));
   return list;
  }
  const paydays=dates(start.month),deposit=source.netCents;
  const annual=deposit*26,average=Math.round(annual/12),amount=paydays.length*deposit;
  const last=months.findLastIndex(x=>x.net+dates(x.month).length*deposit<0);
  const triple=months.find(x=>dates(x.month).length===3);
  support={name:source.name,paydays,deposit,annual,average,amount,total:rent+amount,net:start.net+amount,needed:Math.max(0,-start.net),triple:triple?.month,first:last<months.length-12?months[last+1].month:null};
 }
 return {support,rent,...start,incomplete,ratio:start.cost?rent/start.cost:null,first:first?.month||null,after:months.at(-1).net};
};
globalThis.adexCoverageLines=function(s,unit){
 if(!s||s.unavailable)return [s?.missing?'Missing rent for '+s.missing+' rental(s). Review income before projecting coverage.':'Check missing or paused loan terms and budget records.'];
 const money=n=>(n/100).toLocaleString('en-US',{style:'currency',currency:unit});
 const label=m=>new Date(m+'-01T12:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'});
 return [
  'Rental-only break-even · '+(s.first?label(s.first):'Not reached within 50 years'),
  label(s.month)+' · '+(s.ratio==null?'No expenses recorded':(s.ratio*100).toFixed(1)+'% covered')+' · '+money(Math.abs(s.net))+(s.net<0?' monthly gap':' monthly surplus'),
  'Rent '+money(s.rent)+' · Total budget '+money(s.cost),
  'Full rental payments '+money(s.loans+s.escrow)+' · Includes '+money(s.escrow)+' escrow',
  'Land payments excluding taxes '+money(s.land)+' · Other costs including land taxes '+money(s.operating-s.escrow),
  'Biweekly payments are averaged over 26 debits per year. Escrow is counted once.',
  'Rental-only monthly surplus or shortfall at year 50 · '+money(s.after),
  ...globalThis.adexSupportLines(s),
  (s.incomplete?'Partial budget · '+s.incomplete+' properties have missing cost fields. ':'')+'Assumes flat rents renewed at current rates and flat costs, including continuing escrow and taxes. Includes planned land payments and assumes two extra biweekly half-payments go to principal each year where applicable. Unrecorded costs are excluded. Add monthly reserves under Edit loan and milestones.'
 ];
};
globalThis.adexSupportLines=function(s){
 const a=s?.support;
 if(!a)return [];
 const money=n=>(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
 const label=m=>new Date(m+'-01T12:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'});
 const result=(amount,net)=>(s.cost?((s.rent+amount)*100/s.cost).toFixed(1)+'% covered · ':'')+money(Math.abs(net))+(net<0?' gap':' surplus');
 return [
  'With supplemental income',
  a.name+' · '+money(a.deposit)+' take-home every two weeks · '+money(a.annual)+' per 26 checks',
  label(s.month)+' · '+a.paydays.length+' expected checks on '+a.paydays.map(d=>Number(d.slice(-2))).join(' and ')+' · '+money(a.amount),
  'Rent plus pay '+money(a.total)+' · '+result(a.amount,a.net),
  'Pay needed to cover the rental shortfall '+money(a.needed)+' · '+money(Math.min(a.amount,a.needed))+' covered by expected checks',
  'Monthly average '+money(a.average)+' · '+result(a.average,s.net+a.average),
  'First sustained coverage with pay · '+(a.first?label(a.first):'Not reached within 50 years'),
  'Next three-check month · '+label(a.triple)+' · '+money(3*a.deposit),
  'Scheduled pay only. Holiday shifts, higher checks and late rent are excluded. Mortgage debits use monthly averages.'
 ];
};
