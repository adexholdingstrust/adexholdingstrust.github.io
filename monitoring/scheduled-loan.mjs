export function scheduledLoan(source,today){
 const p={...source}, rows=[...(p.regular||[])];
 p.regular=rows;
 const day=p.paymentDay??15;
 const shift=(month,n)=>{
  const date=new Date(month+'-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+n);
  return date.toISOString().slice(0,7);
 };
 const due=month=>{
  if(p.biweekly&&p.anchor){
   const anchor=Date.parse(p.anchor),start=Date.parse(month+'-01');
   const interval=14*86400000;
   return new Date(anchor+(Math.ceil((start-anchor)/interval)+1)*interval).toISOString().slice(0,10);
  }
  return month+'-'+String(Math.min(day,new Date(Date.parse(shift(month,1)+'-01T00:00:00Z')-86400000).getUTCDate())).padStart(2,'0');
 };
 const net=Math.round(p.monthly*100)-Math.round((p.fee||0)*100);
 let balance=Math.round(p.principal*100);
 p.nextDue=null;
 if(p.paidOn||p.paused||!p.asOf||!Number.isFinite(p.apr)||!(balance>0)||!(net>0))return p;
 let month=p.nextMonth||shift(p.asOf.slice(0,7),1);
 for(let i=0;i<1200&&balance>0;i++){
  const date=due(month);
  const interest=Math.round(balance*p.apr/1200);
  const fixed=Math.round(p.fixedPrincipal*100);
  const principal=Math.min(balance,p.fixedPrincipal?(balance-fixed<=Math.floor((rows.length+1)/2)?balance:fixed):net-interest);
  if(principal<=0)break;
  if(date>today){p.nextDue=date;break;}
  balance-=principal;
  rows.push({date,principal,interest,fee:Math.round((p.fee||0)*100),balance});
  p.principal=balance/100;
  p.asOf=date;
  month=shift(month,1);
 }
 p.nextMonth=month;
 return p;
}