import {scheduledLoan} from './scheduled-loan.mjs';
export async function acquisitionRequest(req,store){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 const ids=["co-townhouse","co-condo","ca-sfh-fallbrook","lagos-sterling-greenbay-apt7","lagos-ibudo-wura-house63","pahrump-nv-232","apache-az-464","navajo-az-10","elko-nv-10a-1","elko-nv-10a-2","iron-ut-113","modena-ut-112","lancaster-ca-253","lancaster-ca-210","valencia-nm-rge-1","valencia-nm-rancho-215"];
 const key=id=>'monitor:milestones:'+id;
 try{
  const base=await store.get('monitor:acquisition:v1','json');
  if(!['lancaster-ca-210','lancaster-ca-253'].every(id=>base?.[id]?.payer==='seller'))return reply({error:'Configuration unavailable'},503);
  const loans=await store.get('monitor:loan-baseline:v1','json')||{};
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
  const project=raw=>{
   const p=scheduledLoan(raw,today);
   if(p.regular.length>(raw.regular?.length||0))p.revision=raw.revision+"@"+p.regular.at(-1).date;
   return p;
  };
  const values=await store.get('monitor:valuations:v1','json')||{};
  const read=async id=>project({payer:'owner',...base[id],...loans[id],paidOn:null,deedOn:null,taxOn:null,revision:'initial',...await store.get(key(id),'json'),autoValue:values[id]??null});
  if(req.method==='GET')return reply(Object.fromEntries(await Promise.all(ids.map(async id=>[id,await read(id)]))));
  if(req.method!=='POST'||req.headers.get('Origin')!=='https://adexholdings.com'||req.headers.get('Content-Type')!=='application/json'||req.headers.get('X-Adex-Action')!=='acquisition')return reply({error:'Invalid request'},403);
  const raw=await req.text();
  if(raw.length>1024)return reply({},413);
  let input;try{input=JSON.parse(raw)}catch{return reply({},400)}
  if(!ids.includes(input?.id))return reply({},400);
  const {id,revision,paidOn,deedOn,taxOn}=input;
  const valid=d=>d===null||(typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&d<=today&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d);
  const seller=base[id]?.payer==='seller';
  if(input.action!==undefined){
   const current=await read(id);
   const history=current.extras||[];
   if(!['extra','reverse'].includes(input.action))return reply({},400);
   if(current.revision!==revision)return reply({error:'This loan changed. Reload before continuing.'},409);
   if(current.paidOn||!current.asOf||!Number.isFinite(current.principal))return reply({error:'An active loan and dated balance are required.'},422);
   const stamp=new Date().toISOString();
   const changes={revision:crypto.randomUUID(),updatedAt:stamp};
   if(input.action==='extra'){
    const {amount,date}=input;
    const cents=Math.round(amount*100),before=Math.round(current.principal*100);
    if(!Number.isFinite(amount)||!Number.isSafeInteger(cents)||cents<1||cents>before||Math.abs(cents-amount*100)>0.0001||!date||!valid(date)||date<current.asOf)
     return reply({error:'Use a positive amount within the remaining balance and a date from the last balance through today.'},422);
    if(history.some(e=>!e.reversedAt&&e.date===date&&e.cents===cents)&&input.confirmDuplicate!==true)
     return reply({error:'A matching payment already exists.',duplicate:true},409);
    changes.principal=(before-cents)/100;
    changes.asOf=date;
    changes.extras=[...history,{id:changes.revision,date,cents,before,previousDate:current.asOf,recordedAt:stamp}];
   }else{
    const last=history.findLast(e=>!e.reversedAt);
    if(!last||last.id!==input.entry||current.asOf!==last.date||Math.round(current.principal*100)!==last.before-last.cents)
     return reply({error:'Only the latest payment can be reversed before a new balance is entered.'},409);
    changes.principal=last.before/100;
    changes.asOf=last.previousDate;
    changes.extras=history.map(e=>e===last?{...e,reversedAt:stamp}:e);
   }
   const saved={...current,...changes};
   delete saved.nextDue;
   delete saved.autoValue;
   await store.put(key(id),JSON.stringify(saved));
   return reply(project({...saved,autoValue:current.autoValue}));
  }
  if(![paidOn,deedOn,taxOn].every(valid)||seller&&taxOn&&(!paidOn||taxOn<paidOn))return reply({error:'Check dates and confirm payoff before transferring taxes.'},422);
  const current=await read(id);
  if(current.revision!==revision)return reply({error:'Record changed. Reload before saving.'},409);
  const loan={};
  for(const field of ['principal','monthly','fee','apr','asOf','target'])loan[field]=Object.hasOwn(input,field)?input[field]:current[field]??null;
  if(paidOn&&loan.principal===0&&!loan.asOf)loan.asOf=paidOn;
  const amount=x=>x===null||Number.isFinite(x)&&x>=0&&x<=1e12&&Math.abs(x*100-Math.round(x*100))<0.001;
  if(![loan.principal,loan.monthly,loan.fee].every(amount)||loan.apr!==null&&(!Number.isFinite(loan.apr)||loan.apr<0||loan.apr>100)||!valid(loan.asOf)||loan.principal!==null&&!loan.asOf||loan.target!==null&&!/^20\d\d-(0[1-9]|1[0-2])$/.test(loan.target))return reply({error:'Invalid loan terms'},422);
  const paymentDay=input.paymentDay??current.paymentDay??15;
  const paused=input.paused??current.paused??false;
  if(!Number.isInteger(paymentDay)||paymentDay<1||paymentDay>31||typeof paused!=='boolean')return reply({error:'Use a payment day between 1 and 31.'},422);
  const reset=loan.asOf!==current.asOf||loan.principal!==current.principal;
  const resume=current.paused&&!paused;
  const nextMonth=resume?new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),1)).toISOString().slice(0,7):reset?null:current.nextMonth||null;
  const holder=input.holder===undefined?current.holder??null:input.holder;
  if(![null,'trust','financier','other'].includes(holder))return reply({error:'Check deed holder.'},422);
  const manualValue=input.manualValue===undefined?current.manualValue??null:input.manualValue;
  const valueDate=input.valueDate===undefined?current.valueDate??null:input.valueDate;
  if(!amount(manualValue)||manualValue===0||!valid(valueDate)||(manualValue===null)!==(valueDate===null))return reply({error:'Enter a positive market value and its date, or clear both.'},422);
  const otherMonthly=input.otherMonthly===undefined?current.otherMonthly??null:input.otherMonthly;
  if(!amount(otherMonthly))return reply({error:'Use a nonnegative monthly expense.'},422);
  const data={otherMonthly,manualValue,valueDate,holder,paymentDay,paused,nextMonth,regular:current.regular||[],extras:current.extras||[],approximate:current.approximate===true&&current.principal===loan.principal,...loan,paidOn,deedOn,taxOn,payer:taxOn||!seller?'owner':'seller',revision:crypto.randomUUID(),updatedAt:new Date().toISOString()};
  await store.put(key(id),JSON.stringify(data));
  return reply(project({...current,...data}));
 }catch{return reply({error:'Storage unavailable. Changes were not saved. Retry later.'},503)}
}