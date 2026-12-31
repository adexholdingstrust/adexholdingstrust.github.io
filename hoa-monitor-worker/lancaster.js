import {localDate,validDate} from './snapshots.js';
export async function billSchedule(env,id,now){
 if(!['lancaster-ca-210','lancaster-ca-253'].includes(id))return null;
 const today=localDate(now,'America/Los_Angeles');
 const year=Number(today.slice(0,4))-(today.slice(5,7)<'07'?1:0);
 const b=await env.HOA_MONITOR_KV.get('monitor:bill:'+id+':'+year,'json');
 if(!b||b.propertyId!==id||b.taxYear!==year+'/'+(year+1)||!validDate(b.verifiedOn)||b.verifiedOn>today||
   !Array.isArray(b.installments)||b.installments.length!==2)return null;
 const items=b.installments;
 if(items[0].dueDate!==year+'-11-01'||items[1].dueDate!==(year+1)+'-02-01'||
    !items.every(i=>Number.isFinite(i.amount)&&i.amount>0&&validDate(i.delinquentAfter)&&i.delinquentAfter>=i.dueDate)||
    items.reduce((a,i)=>a+Math.round(i.amount*100),0)!==Math.round(b.annualAssessment*100))return null;
 const next=items.find(i=>i.delinquentAfter>=today)||items[1];
 const days=date=>(Date.parse(date)-Date.parse(today))/86400000;
 const until=days(next.dueDate),limit=days(next.delinquentAfter);
 const event=limit<0?'review':limit<=3?'deadline':limit<=14?'two-weeks':until<=0?'due':until<=7?'one-week':until<=30?'upcoming':'schedule';
 return {...b,next,event};
}
export function billNotice(b){
 const parcel=b.propertyId.split('-').pop();
 return {subject:'Lancaster '+parcel+' | Installment review | '+b.taxYear,text:[
 'Annual bill verified '+b.verifiedOn+'. Payment status and remaining balance are unverified.',
 ...b.installments.map((i,n)=>'Installment '+(n+1)+' — $'+i.amount.toFixed(2)+' due '+i.dueDate+' (printed cutoff '+i.delinquentAfter+')'),
 ...(b.priorWarning?['The bill includes a prior-year delinquency warning. Check current county records before paying.']:[]),
 'Review receipts and current deadlines at https://ttc.lacounty.gov/ . No payment has been initiated.'
 ].join('\n')};
}
