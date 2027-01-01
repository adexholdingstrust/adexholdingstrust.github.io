// Remaining interest in cents. The two extra debits are modeled six months apart.
globalThis.adexInterestSavings=function(p){
 if(!p?.biweekly||p.paidOn||p.paused||!p.nextMonth||!(p.principal>0)||!Number.isFinite(p.apr))return null;
 const pi=Math.round(p.monthly*100)-Math.round((p.fee||0)*100);
 function simulate(extra){
  let balance=Math.round(p.principal*100),interest=0;
  const date=new Date(p.nextMonth+'-01T12:00:00Z');
  for(let i=1;i<=1200;i++){
   const charge=Math.round(balance*p.apr/1200);
   if(!(pi>charge))return null;
   interest+=charge;
   balance+=charge-pi;
   if(i%6===0)balance-=extra;
   if(balance<=0)return {months:i,end:date.toISOString().slice(0,7),interest};
   date.setUTCMonth(date.getUTCMonth()+1);
  }
  return null;
 }
 const base=simulate(0),fast=simulate(Math.round(p.biweekly*100));
 if(!base||!fast)return null;
 return {base,fast,saved:base.interest-fast.interest,months:base.months-fast.months};
};
