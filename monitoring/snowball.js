// Inputs already include scheduled payments through the local reporting date.
// Amounts inside the simulation are integer cents. Never mutate the ledger.
globalThis.adexSnowball=function(plans,date,override,priority){
 const cents=v=>Math.round((v||0)*100);
 const entries=Object.entries(plans).filter(([,p])=>p.snowball);
 if(!entries.length)return null;
 const extra=cents(override??entries.find(([,p])=>p.snowballExtra!=null)?.[1].snowballExtra);
 const current=date.slice(0,7);
 const loans=entries.map(([id,p])=>({
  id,p,start:p.paidOn?0:cents(p.principal),left:p.paidOn?0:cents(p.principal),
  gross:cents(p.monthly),fee:cents(p.fee),tax:cents(p.taxIncluded),
  spent:[...(p.regular||[]),...(p.extras||[])].reduce((s,r)=>s+(!r.reversedAt&&r.date?.startsWith(current)?r.cents??(r.principal+r.interest+r.fee):0),0)
 }));
 if(loans.some(l=>l.left&&(l.p.paused||l.p.apr!==0||l.gross<=l.fee||!l.p.nextMonth)))return {blocked:true};
 const sum=fn=>loans.reduce((n,l)=>n+fn(l),0);
 const budget=extra+sum(l=>l.gross),balance=sum(l=>l.start);
 const cursor=new Date(current+'-01T12:00:00Z');
 if(!loans.some(l=>l.spent||l.p.nextMonth===current))cursor.setUTCMonth(cursor.getUTCMonth()+1);
 const months=[];
 while(loans.some(l=>l.left)&&months.length<1200){
  const month=cursor.toISOString().slice(0,7);
  let available=budget;
  const allocations={};
  for(const l of loans){
   if(month===current)available-=l.spent;
   if(!l.left){
    if(month!==current||!l.p.regular?.some(r=>r.date.startsWith(month)))available-=l.tax;
    continue;
   }
   if(l.p.nextMonth>month)continue;
   const principal=Math.min(l.left,l.gross-l.fee);
   l.left-=principal;
   available-=principal+l.fee;
   if(!l.left)l.end=month;
  }
  const open=loans.filter(l=>l.left).sort((a,b)=>Number(b.id===priority)-Number(a.id===priority)||a.left-b.left);
  for(const l of open){
   if(available<=0)break;
   const amount=Math.min(available,l.left);
   allocations[l.id]=amount;
   available-=amount;
   l.left-=amount;
   if(!l.left)l.end=month;
  }
  for(const l of loans)if(l.p.target===month)l.gap=l.left;
  months.push({month,allocations,balance:sum(l=>l.left)});
  cursor.setUTCMonth(cursor.getUTCMonth()+1);
 }
 loans.sort((a,b)=>(a.end||'').localeCompare(b.end||''));
 return {loans,months,extra,budget,balance,end:months.at(-1)?.month};
};
