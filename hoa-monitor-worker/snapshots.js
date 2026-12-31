// Collector contract. Never accept credentials or infer payment from an account balance.
import {classifyHOAPayment,HOA_POLICY} from '../monitoring/hoa-rules.js';
export const HOA_PROPERTIES = Object.freeze({
  'aurora-oxford-co': {provider:'LCM', host:'lcmpropertymanagement.com', zone:'America/Denver'},
  'aurora-hoye-co': {provider:'TownSq', host:'app.townsq.io', zone:'America/Denver'},
  'fallbrook-ca': {provider:'FrontSteps', host:'horsecreekridge.frontsteps.com', zone:'America/Los_Angeles'}
});
export function localDate(now, zone) {
  return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function validDate(value) {
  return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
const money = value => typeof value==='number' && Number.isFinite(value) && value>=0 && value<=100000000 && Math.abs(value*100-Math.round(value*100))<0.00001;
function keys(value, allowed) {
  if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(k=>!allowed.includes(k))) throw Error('Invalid fields');
}
export function validateSnapshot(value, taxProperties, now = new Date()) {
  keys(value,['kind','propertyId','provider','sourceUrl','observedAt','sourceUpdatedAt','dueDate','amountDue','balanceDue','payments','monthlyAssessment','annualAssessment','taxYear','autopayScheduled','countySettlement','installments','assessmentScope','paymentOptions','payleaseCredits','currentCharge','ledgerProblem']);
  const hoa=HOA_PROPERTIES[value.propertyId];
  const tax=taxProperties.find(p=>p.propertyId===value.propertyId);
  if(!['hoa','tax'].includes(value.kind) || (value.kind==='hoa'?!hoa:!tax)) throw Error('Unknown property');
  const zone=value.kind==='hoa'?hoa.zone:tax.state==='AZ'?'America/Phoenix':tax.state==='CA'||tax.state==='NV'?'America/Los_Angeles':'America/Denver';
  const observed=Date.parse(value.observedAt);
  if(typeof value.observedAt!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.observedAt) || !Number.isFinite(observed) || observed>now.getTime()+60000 || now-observed>48*3600000) throw Error('Stale observation');
  if(value.sourceUpdatedAt!==undefined && value.sourceUpdatedAt!==null && (typeof value.sourceUpdatedAt!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.sourceUpdatedAt) || !Number.isFinite(Date.parse(value.sourceUpdatedAt)) || Date.parse(value.sourceUpdatedAt)>observed+60000))throw Error('Invalid source update');
  const host=value.kind==='hoa'?hoa.host:new URL(tax.taxPortalUrl).hostname;
  const url=new URL(value.sourceUrl);
  if(url.protocol!=='https:' || url.hostname!==host || url.username || url.password || url.hash) throw Error('Invalid source');
  if(value.kind==='hoa' && value.provider!==hoa.provider) throw Error('Provider mismatch');
  if(!(validDate(value.dueDate) || value.dueDate===null) || !(money(value.amountDue) || value.amountDue===null && (value.kind==='hoa'||value.kind==='tax'&&Array.isArray(value.paymentOptions))) || !(value.balanceDue===null || typeof value.balanceDue==='number' && Number.isFinite(value.balanceDue) && Math.abs(value.balanceDue)<=100000000) || !Array.isArray(value.payments) || value.payments.length>1000) throw Error('Invalid obligation');
  if(value.monthlyAssessment!==undefined && !money(value.monthlyAssessment)) throw Error('Invalid assessment');
  if(value.annualAssessment!==undefined && !money(value.annualAssessment)) throw Error('Invalid assessment');
  if(value.assessmentScope!==undefined && (value.kind!=='tax'||!['full_assessment','base_tax_only'].includes(value.assessmentScope)))throw Error('Invalid assessment scope');
  if(value.kind==='tax' && !/^20\d{2}(\/20\d{2})?$/.test(value.taxYear||'')) throw Error('Invalid tax year');
  if(value.autopayScheduled!==undefined && typeof value.autopayScheduled!=='boolean') throw Error('Invalid autopay');
  if(value.paymentOptions!==undefined) {
    if(value.kind!=='tax'||value.propertyId!=='apache-az-464'||!Array.isArray(value.paymentOptions)||value.paymentOptions.length!==2||value.countySettlement!==undefined)throw Error('Invalid county alternatives');
    const types=new Set();
    for(const item of value.paymentOptions){keys(item,['type','dueDate','amount']);if(!['first_half_option','full_payment_option'].includes(item.type)||types.has(item.type)||!validDate(item.dueDate)||!money(item.amount))throw Error('Invalid payment option');types.add(item.type);}
  }
  if(value.installments!==undefined) {
    if(value.kind!=='tax' || !Array.isArray(value.installments) || value.installments.length>12) throw Error('Invalid installments');
    let previous='';
    for(const item of value.installments) {
      keys(item,['dueDate','amount']);
      if(!validDate(item.dueDate) || item.dueDate<=previous || !money(item.amount)) throw Error('Invalid installment');
      previous=item.dueDate;
    }
  }
  if(value.countySettlement!==undefined) {
    const proof=value.countySettlement;
    if(value.kind!=='tax'||!money(value.annualAssessment)||value.annualAssessment<=0)throw Error('Invalid county settlement');
    if(proof.method==='county_account_and_bill'){
      keys(proof,['method','postedTotal','currentYearBalance','billPreviousPayments']);
      if(!money(proof.postedTotal)||!money(proof.currentYearBalance)||!money(proof.billPreviousPayments)||proof.postedTotal!==proof.billPreviousPayments)throw Error('Invalid county settlement');
    }else if(proof.method==='county_ledger_and_receipts'){
      keys(proof,['method','postedTotal','currentYearBalance','receiptTotal','taxDetailTotal','interestAndFees','latestReceiptOn']);
      if(!['navajo-az-10','apache-az-464'].includes(value.propertyId)||!money(proof.postedTotal)||!money(proof.currentYearBalance)||!money(proof.receiptTotal)||!money(proof.taxDetailTotal)||!money(proof.interestAndFees)||proof.postedTotal!==proof.receiptTotal||proof.taxDetailTotal!==value.annualAssessment||Math.round(proof.postedTotal*100)!==Math.round(value.annualAssessment*100)+Math.round(proof.interestAndFees*100)||!validDate(proof.latestReceiptOn)||proof.latestReceiptOn>localDate(new Date(observed),zone))throw Error('Invalid county receipt settlement');
    }else throw Error('Invalid county settlement method');
  }
  if(value.ledgerProblem!==undefined && (value.ledgerProblem!==true||value.kind!=='hoa'||hoa.provider!=='LCM'))throw Error('Invalid ledger flag');
  if(value.currentCharge!==undefined){
    const c=value.currentCharge,today=localDate(new Date(observed),zone);
    keys(c,['date','amount']);
    if(value.kind!=='hoa'||hoa.provider!=='LCM'||!validDate(c.date)||c.date>today||c.date.slice(0,7)!==today.slice(0,7)||!money(c.amount)||c.amount<=0||!(value.dueDate>today))throw Error('Invalid current charge');
  }
  if(value.payleaseCredits!==undefined){
    if(value.kind!=='hoa'||hoa.provider!=='LCM'||!Array.isArray(value.payleaseCredits)||value.payleaseCredits.length>1000||!validDate(value.dueDate))throw Error('Invalid Paylease credits');
    const today=localDate(new Date(observed),zone);
    for(const credit of value.payleaseCredits){
      keys(credit,['postedOn','amount']);
      if(!money(credit.amount)||credit.amount<=0||!validDate(credit.postedOn)||credit.postedOn<(value.currentCharge?.date||value.dueDate)||credit.postedOn>today)throw Error('Invalid Paylease credit');
    }
  }
  const references=new Set();
  for(const p of value.payments) {
    keys(p,['reference','amount','dueDate','postedOn','status','evidence']);
    if(value.kind==='hoa' && p.evidence!=='hoa_account_ledger') throw Error('HOA payment requires account ledger evidence');
    if(typeof p.reference!=='string' || !/^[a-zA-Z0-9._:-]{1,120}$/.test(p.reference) || references.has(p.reference) || !money(p.amount) || p.amount<=0 || !validDate(p.dueDate) || !validDate(p.postedOn) || p.postedOn>localDate(new Date(observed),zone) || !['posted','scheduled','failed','returned','nsf','reversed'].includes(p.status)) throw Error('Invalid payment evidence');
    references.add(p.reference);
  }
  return {...value,zone};
}
function evaluateBaseSnapshot(snapshot, now = new Date()) {
  const asOfDate=localDate(now,snapshot.zone);
  const balanceOnly=snapshot.kind==='hoa'&&snapshot.propertyId==='fallbrook-ca';
  if(now-Date.parse(snapshot.observedAt)>48*3600000) return {status:'stale',paymentConfirmed:false,asOfDate,alertType:'monitor_stale',...(balanceOnly?{monitoringMode:'balance_only'}:{})};
  if(balanceOnly) {
    if(snapshot.balanceDue===null)return {status:'balance_unavailable',monitoringMode:'balance_only',paymentConfirmed:false,asOfDate,requiresHumanReview:true,alertType:'balance_unavailable'};
    const status=snapshot.balanceDue<0?'credit_balance':snapshot.balanceDue===0?'no_balance_due':'balance_due';
    return {status,monitoringMode:'balance_only',paymentConfirmed:false,asOfDate,requiresHumanReview:snapshot.balanceDue>0,alertType:snapshot.balanceDue>0?'balance_due':'balance_update'};
  }
  if(snapshot.kind==='hoa' && (snapshot.dueDate===null || snapshot.amountDue===null))return {status:'payment_unverified',paymentConfirmed:false,asOfDate,requiresHumanReview:true,alertType:'payment_verification_due',sourceStale:snapshot.sourceUpdatedAt?now-Date.parse(snapshot.sourceUpdatedAt)>48*3600000:null};
  if(snapshot.kind==='tax'&&snapshot.assessmentScope==='base_tax_only')return {status:'assessment_incomplete',paymentConfirmed:false,asOfDate,requiresHumanReview:true,alertType:'assessment_verification_due'};
  if(snapshot.kind==='tax'&&snapshot.paymentOptions)return {status:'payment_options_unverified',paymentConfirmed:false,asOfDate,requiresHumanReview:true,alertType:'payment_options_review'};
  const proof=snapshot.countySettlement;
  if(snapshot.kind==='tax' && proof && proof.postedTotal>=snapshot.annualAssessment && proof.currentYearBalance===0 && snapshot.balanceDue===0)
    return {status:'paid',paymentConfirmed:true,asOfDate,alertType:'payment_confirmed',evidence:proof.method};
  if(snapshot.kind==='tax' && snapshot.balanceDue===null) {
    const days=snapshot.dueDate===null ? null : Math.round((Date.parse(snapshot.dueDate+'T00:00:00Z')-Date.parse(asOfDate+'T00:00:00Z'))/86400000);
    const previousInstallment=snapshot.installments?.some(item=>item.dueDate<asOfDate) || false;
    return {status:'payment_unverified',paymentConfirmed:false,asOfDate,daysUntilDue:days,requiresHumanReview:previousInstallment,alertType:previousInstallment || days!==null && days<=30?'payment_verification_due':null};
  }
  if(snapshot.dueDate===null)return {status:'deadline_unverified',paymentConfirmed:false,asOfDate,requiresHumanReview:snapshot.balanceDue>0,alertType:snapshot.balanceDue>0?'deadline_verification_due':null};
  // Stored observations must also satisfy the current evidence requirement.
  const payments=snapshot.kind==='hoa'?snapshot.payments.filter(p=>p.evidence==='hoa_account_ledger'):snapshot.payments;
  const result=classifyHOAPayment({...snapshot,payments,asOfDate});
  if(snapshot.kind==='hoa' && result.status==='overdue') {
    return {...result,status:'payment_unverified',asOfDate,paymentConfirmed:false,requiresHumanReview:true,alertType:'payment_verification_due'};
  }
  const daysUntilDue=Math.round((Date.parse(snapshot.dueDate+'T00:00:00Z')-Date.parse(asOfDate+'T00:00:00Z'))/86400000);
  const paymentConfirmed=result.status==='paid';
  const alertType=paymentConfirmed?'payment_confirmed':result.status==='payment_failed'?'payment_problem':
    result.status==='overdue' && snapshot.kind==='hoa' && asOfDate>=snapshot.dueDate.slice(0,7)+'-07'?'unconfirmed_by_seventh':result.status==='overdue'?'overdue':daysUntilDue>=0&&daysUntilDue<=(snapshot.kind==='tax'?30:5)&&snapshot.amountDue>0?'upcoming_assessment':null;
  return {...result,asOfDate,paymentConfirmed,daysUntilDue,alertType,...(paymentConfirmed && snapshot.kind==='hoa'?{evidence:'hoa_account_ledger'}:{})};
}

// Owner-set monitoring dates do not rewrite portal assessment/payment allocation dates.
export function evaluateSnapshot(snapshot,now=new Date()) {
 const result=evaluateBaseSnapshot(snapshot,now);
 if(snapshot.kind!=='hoa')return result;
 const month=result.asOfDate.slice(0,7),day=Number(result.asOfDate.slice(8));
 const monitoringDueDate=month+'-'+String(HOA_POLICY.dueDay).padStart(2,'0');
 const currentAssessment=snapshot.dueDate?.slice(0,7)===month;
 if(result.paymentConfirmed&&!currentAssessment){result.paymentConfirmed=false;result.status='payment_unverified';result.alertType='payment_verification_due';delete result.evidence;}
 const coveredBalance=result.monitoringMode==='balance_only'&&result.status!=='stale'&&snapshot.balanceDue!==null&&snapshot.balanceDue<=0;
 const ledgerCovered=result.monitoringMode!=='balance_only' && Number.isFinite(snapshot.balanceDue) &&
  snapshot.balanceDue<=0 && result.status!=='stale' && !result.sourceStale && result.status!=='payment_failed' &&
  !snapshot.payments.some(p=>p.dueDate===snapshot.dueDate && ['failed','returned','reversed','nsf'].includes(p.status));
 const upcoming=snapshot.provider==='LCM' && snapshot.dueDate>result.asOfDate &&
  result.status!=='stale' && result.status!=='payment_failed' && snapshot.balanceDue>0 &&
  snapshot.balanceDue<=snapshot.amountDue;
 // A posted credit can be compared to the charge without inferring allocation or account balance.
 const posting = snapshot.propertyId==='aurora-oxford-co' && snapshot.provider==='LCM' &&
  currentAssessment && snapshot.balanceDue===null && snapshot.amountDue>0 &&
  result.status!=='stale' && !result.paymentConfirmed && !snapshot.payments.length &&
  (!snapshot.sourceUpdatedAt || now-Date.parse(snapshot.sourceUpdatedAt)<=48*3600000) &&
  snapshot.payleaseCredits?.length===1 && snapshot.payleaseCredits[0];
 const postedEnough = posting && posting.postedOn>=snapshot.dueDate && posting.postedOn<=result.asOfDate &&
  Math.round(posting.amount*100)>=Math.round(snapshot.amountDue*100);
 const unresolved=snapshot.ledgerProblem||!postedEnough&&!upcoming&&!result.paymentConfirmed&&!coveredBalance&&!ledgerCovered;
 const priority=unresolved&&day>=HOA_POLICY.verifyByDay?'important':'routine';
 if(snapshot.ledgerProblem&&result.status!=='stale'){
  result.status='payment_unverified';result.paymentConfirmed=false;result.alertType='payment_verification_due';
 }else if(postedEnough){
  result.status='payment_unverified';
  result.alertType='payment_posted';
  result.postedExcessCents=Math.round(posting.amount*100)-Math.round(snapshot.amountDue*100);
  result.requiresAttention=false;
 }else if(upcoming){
  result.status='upcoming_assessment';
  result.alertType='upcoming_assessment';
 }else if(ledgerCovered&&!result.paymentConfirmed){
  result.status=snapshot.balanceDue<0?'credit_balance':'no_balance_due';
  result.alertType='balance_update';
 }else if(result.monitoringMode!=='balance_only'&&result.status!=='stale'&&!result.paymentConfirmed){
  result.status=result.status==='payment_failed'?'payment_failed':'payment_unverified';
  result.alertType=result.status==='payment_failed'?'payment_problem':priority==='important'?'payment_review_important':'payment_verification_due';
 }
 return {...result,daysUntilDue:HOA_POLICY.dueDay-day,daysPastDue:day-HOA_POLICY.dueDay,monitoringDueDate,monitoringAmountDue:currentAssessment?snapshot.amountDue:null,dueDateBasis:'owner_monitoring_policy',priority,requiresHumanReview:unresolved,reviewByDate:month+'-'+String(HOA_POLICY.verifyByDay).padStart(2,'0'),pastMonitoringDueDate:day>HOA_POLICY.dueDay};
}

export function reconcileOxford(snapshot,result){
 if(snapshot.propertyId!=='aurora-oxford-co'||result.status==='stale'||snapshot.ledgerProblem||!snapshot.payleaseCredits?.length)return null;
 const cycle=snapshot.currentCharge||{date:snapshot.dueDate,amount:snapshot.amountDue};
 if(!cycle.date||cycle.date.slice(0,7)!==result.asOfDate.slice(0,7)||!(cycle.amount>0))return null;
 const cents=n=>Math.round(n*100);
 const paid=snapshot.payleaseCredits.reduce((total,c)=>total+cents(c.amount),0);
 const next=snapshot.currentCharge?cents(snapshot.amountDue):0;
 return {posted:paid/100,charge:cycle.amount,reconciled:Number.isFinite(snapshot.balanceDue)&&cents(cycle.amount)+next-paid===cents(snapshot.balanceDue)};
}
