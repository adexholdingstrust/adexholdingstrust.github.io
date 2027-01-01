import {scheduledLoan} from '../monitoring/scheduled-loan.mjs';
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
export function billNotice(b,owner=false){
 const parcel=b.propertyId.split('-').pop();
 return {subject:'Lancaster '+parcel+(owner?' | Owner tax review | ':' | Seller tax receipt review | ')+b.taxYear,text:[
 owner?'Tax responsibility is recorded as yours. Review the county account and prior receipts to avoid duplicate payment.':'The seller is responsible for property taxes until payoff. Request a dated county receipt from the seller for this parcel and check the installment. No Adex payment is requested.',
 'Annual bill verified '+b.verifiedOn+'. Payment status and remaining balance are unverified.',
 ...b.installments.map((i,n)=>'Installment '+(n+1)+' — $'+i.amount.toFixed(2)+' due '+i.dueDate+' (printed cutoff '+i.delinquentAfter+')'),
 ...(b.priorWarning?['The bill includes a prior-year delinquency warning. Verify resolution with the county.']:[]),
 'Review receipts and current deadlines at https://ttc.lacounty.gov/ . No payment has been initiated.'
 ].join('\n')};
}

export async function acquisitionPlans(env,now=new Date()){
 const loans=await env.HOA_MONITOR_KV.get('monitor:loan-baseline:v1','json')||{};
 const plans=await env.HOA_MONITOR_KV.get('monitor:acquisition:v1','json');
 const result={};
 for(const id of ['lancaster-ca-210','lancaster-ca-253']){
  const p=plans?.[id];
  if(p?.payer==='seller' && [1,2].includes(p.number) && /^20\d\d-(0[1-9]|1[0-2])$/.test(p.target))
   {
    const state=await env.HOA_MONITOR_KV.get('monitor:milestones:'+id,'json');
    const projected=scheduledLoan({...p,...loans[id],...state},localDate(now,'America/Los_Angeles'));
    result[id]={number:p.number,target:projected.principal===0&&projected.asOf?projected.asOf.slice(0,7):payoffMonth({...projected,paidOn:null})||p.target,payer:state?.taxOn?'owner':'seller',paidOn:state?.paidOn||null,deedOn:state?.deedOn||null,taxOn:state?.taxOn||null};
   }
 }
 return result;
}
export function transferReview(plan,now){
 const month=localDate(now,'America/Los_Angeles').slice(0,7);
 const delta=(Number(plan.target.slice(0,4))-Number(month.slice(0,4)))*12+Number(plan.target.slice(5))-Number(month.slice(5));
 if(plan.paidOn){
  const todo=[!plan.deedOn&&'Confirm deed recording',!plan.taxOn&&'Confirm tax responsibility'].filter(Boolean);
  return todo.length?{month,subject:'Lancaster '+plan.number+' | Transfer follow-up',text:'Payoff recorded. '+todo.join('. ')+'. Update the finance dashboard when confirmed.'}:null;
 }
 if(delta>1)return null;
 return {month,subject:'Lancaster '+plan.number+' | '+(delta===1?'Prepare for payoff':'Confirm payoff and deed status'),text:[
 'Estimated payoff month '+plan.target+'. Confirm the final balance and obtain a payoff statement and tax receipts from the seller.',
 'After payoff, obtain the deed, confirm recording and county ownership, and update the tax payer and receipt monitoring. The estimate alone does not change responsibility.'
 ].join('\n')};
}

export function payoffMonth(p){
 if(p.paidOn)return p.paidOn.slice(0,7);
 if(p.target)return p.target;
 if(!p.asOf||!(p.principal>0)||p.apr==null||!(p.monthly>0))return null;
 const payment=p.monthly-(p.fee||0),r=p.apr/1200;
 if(payment<=p.principal*r)return null;
 const n=p.fixedPrincipal?Math.ceil((p.principal-(p.regular?.length+Math.ceil(p.principal/p.fixedPrincipal)||0)*0.005)/p.fixedPrincipal):Math.ceil((r?-Math.log1p(-p.principal*r/payment)/Math.log1p(r):p.principal/payment)-1e-9);
 if(n<1||n>1200)return null;
 const date=new Date((p.nextMonth||p.asOf.slice(0,7))+'-01T12:00:00Z');
 date.setUTCMonth(date.getUTCMonth()+n-(p.nextMonth?1:0));
 return date.toISOString().slice(0,7);
}
