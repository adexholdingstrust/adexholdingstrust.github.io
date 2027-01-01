/* =========================================================
   ADEX HOLDINGS TRUST — FINANCE LOGIC
   finance.js
   Source of truth:
   - Property metadata: assets/financials.js (window.ADEX_DATA)
   - Financial records: Cloudflare Worker KV
========================================================= */

const API_BASE = "/api/finance-api";
const FINANCE_BOOTSTRAP = `${API_BASE}/bootstrap`;
const FINANCE_GET = `${API_BASE}/financials`;
const FINANCE_SAVE = `${API_BASE}/financials/update`;

const num = (v) => Number(String(v ?? "").replace(/[^0-9.-]/g, "")) || 0;

/* ---------------- FINANCIAL METRICS CONFIG ---------------- */

// Debt Service Coverage Ratio thresholds
const DSCR_CONFIG = {
  healthy: 1.25,
  caution: 1.0
};

// Portfolio stress scoring weights
const PORTFOLIO_STRESS_CONFIG = {
  dscrFail: 2,      // DSCR < 1.0
  dscrCaution: 1,   // DSCR between 1.0 and 1.25
  negativeCash: 1,  // Monthly cash flow < 0
  leaseRisk: 1      // Lease expiring ≤ 90 days
};

/* ---------------- CASH RUNWAY (STRESS TESTING) ---------------- */

function computeRunway(cashReserves, monthlyNet) {
  if (!cashReserves || monthlyNet >= 0) return null;
  return Math.floor(cashReserves / Math.abs(monthlyNet));
}

/* ---------------- STATE ---------------- */

let PROPERTIES = [];
let FINANCIALS = {};
let SELECTED = new Set();
let READ_ONLY = false;

/* ---------------- HELPERS ---------------- */

const $ = (id) => document.getElementById(id);

const usd = (v) =>
  Number(v || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });

function getActiveMonth() {
  return $("activeMonth")?.value || null;
}

const daysUntil = (iso) => {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
};
/* ---------------- HOA FORMATTERS ---------------- */

// Format phone numbers: one 10-digit number per line
function formatHOAPhone(phone) {
  if (!phone) return "—";

  // Extract digit groups (10 digits each)
  const digits = phone.replace(/\D/g, "");
  const groups = digits.match(/\d{10}/g) || [];

  if (!groups.length) return phone;

  const formatted = groups.map(d =>
    `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`
  );

  return `
    <div class="hoa-phone">
      ${formatted.map(p => `<div class="hoa-phone-line">${p}</div>`).join("")}
    </div>
  `;
}
// Split multiple emails cleanly
function formatHOAEmail(email) {
  if (!email) return "—";

  const parts = email
    .replace(/and/gi, ",")
    .split(",")
    .map(e => e.trim())
    .filter(Boolean);

  if (parts.length === 1) {
    return `<a href="mailto:${parts[0]}">${parts[0]}</a>`;
  }

  return `
    <div class="hoa-email">
      ${parts
        .map(e => `<a href="mailto:${e}">${e}</a>`)
        .join("")}
    </div>
  `;
}

/* County tax actuals are annual; finance KV values remain untouched. */
const acquisitionIds=['lancaster-ca-210','lancaster-ca-253'];
const milestoneUrl='/api/finance-api/financials?view=acquisition';
let plans={};
const sellerPays=(id,month)=>acquisitionIds.includes(id)&&(!plans[id]?.taxOn||monitorMonth(month)<plans[id].taxOn.slice(0,7));
function adjustedRecord(id,record,month){
 const paid=plans[id]?.paidOn;
 const plan=plans[id];
 if(plan?.rentStart&&monitorMonth(month)>=plan.rentStart&&monitorMonth(month)<=plan.rentEnd)record={...record,rent:plan.annualRent/12};
 if(paid&&monitorMonth(month)>=paid.slice(0,7))return {...record,mortgage:0};
 if(!paid&&plan?.monthly&&(!plan.startMonth||monitorMonth(month)>=plan.startMonth)){
  const installment=plan.fixedPrincipal?plan.fixedPrincipal+plan.principal*plan.apr/1200:plan.monthly;
  const escrow=/^(ca-|co-)/.test(id)?Number(plan.fee||0):0;
  const included=Number(plan.taxIncluded||0);
  const debit=Number(plan.biweekly||0);
  return {...record,mortgage:debit?debit*26/12:installment,escrow,included,debit};
 }
 return plans[id]?.monthly!=null&&!Number(record.mortgage)?{...record,mortgage:plans[id].monthly}:record;
}
async function loadPlans(){
 try{
  const response=await fetch(milestoneUrl,{cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!acquisitionIds.every(id=>data[id]?.revision))throw Error();
  plans=data;
 }catch{plans={};}
}
function payoffMonth(p){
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
function renderSnowball(){
 const root=document.getElementById('snowball');
 if(!root||!globalThis.adexSnowball)return;
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
 const money=c=>(c/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
 const when=m=>m?new Date(m+'-01T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',year:'numeric'}):'—';
 const names={'lancaster-ca-210':'Lancaster 1','lancaster-ca-253':'Lancaster 2','valencia-nm-rancho-215':'Valencia · Rancho Rio Grande','apache-az-464':'Apache County','pahrump-nv-232':'Pahrump'};
 const initial=adexSnowball(plans,date);
 if(!initial||initial.blocked){
  root.textContent=initial?'Forecast paused. Check for paused loans, interest or incomplete terms.':'Waiting for private loan data.';
  return;
 }
 root.innerHTML='<div class="snowFlex"><label>Monthly extra ($)<input type="number" min="0" max="10000000" step=".01"></label><label>Payoff order<select><option value="">Smallest balance first</option><option value="lancaster-ca-253">Lancaster 2 first</option></select></label><button type="button">Reset</button></div><div aria-live="polite"></div>';
 const input=root.querySelector('input'),select=root.querySelector('select'),out=root.lastElementChild;
 function draw(){
  if(!input.value||!input.validity.valid){out.textContent='Enter a valid monthly amount.';return;}
  const s=adexSnowball(plans,date,Number(input.value),select.value);
  const next=s.months[0];
  if(!next){out.textContent='No remaining principal in this plan. Confirm final payoffs with the sellers.';return;}
  const allocation=m=>Object.entries(m.allocations).map(([id,c])=>money(c)+' → '+names[id]).join(' · ')||'No extra due';
  const metric=(label,value)=>'<div><small>'+label+'</small><strong>'+value+'</strong></div>';
  out.innerHTML='<div class="snowFlex snowStats">'+metric('Land principal',money(s.balance))+metric('Monthly budget',money(s.budget))+metric('Projected finish',when(s.end))+metric('Months in plan',s.months.length)+'</div>'+
   '<div style="border-left:3px solid #bb975b;padding:8px 14px"><small>'+when(next.month)+' · Additional principal</small><strong>'+allocation(next)+'</strong></div>'+
   s.loans.filter(l=>l.gap).map(l=>'<p>'+names[l.id]+' · '+money(l.gap)+' still needed by '+when(l.p.target)+' under this scenario.</p>').join('')+
   '<h3>Projected payoff order</h3>'+s.loans.filter(l=>l.start).map(l=>{
    const percent=Math.max(0,Math.min(100,Math.round(100-l.start/l.p.original)));
    return '<div class="snowFlex snowRow"><div><b>'+names[l.id]+'</b><br><progress max="100" value="'+percent+'"></progress> '+percent+'% paid</div>'+metric('Remaining',money(l.start))+metric('Payoff',when(l.end))+metric('Monthly rollover',money(l.gross-l.tax))+'</div>';
   }).join('')+
   '<details><summary>Monthly plan and projected balances</summary>'+s.months.map(m=>'<p>'+when(m.month)+' · '+allocation(m)+'<br><small>'+money(m.balance)+' remaining after payments</small></p>').join('')+'</details>'+
   '<p>Preview only. Minimums come first. Unused payments roll forward after reserving included taxes. Other ownership costs are separate. Record actual extra principal below. Reset restores the email plan.</p>';
 }
 input.oninput=select.onchange=draw;
 (root.querySelector('button').onclick=()=>{input.value=initial.extra/100;select.value='';draw();})();
}

function scheduledLoan(source,today){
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
function renderWealth(){
 const root=document.getElementById('wealth');
 if(!root)return;
 const unit=root.querySelector('[aria-pressed=true]').dataset.unit;
 for(const b of root.querySelectorAll('[data-unit]'))b.onclick=()=>{
  root.querySelectorAll('[data-unit]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  renderWealth();
 };
 const now=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date()),month=now.slice(0,7);
 const fmt=x=>x==null?'—':x.toLocaleString('en-US',{style:'currency',currency:unit,maximumFractionDigits:2});
 const list=Object.entries(plans).filter(([id])=>id.startsWith('lagos-')===(unit==='NGN')).map(([id,p])=>{
  const auto=p.autoValue?.value?p.autoValue:null;
  const val=p.manualValue&&(!auto||p.valueDate>=auto.date)?{source:'Manual',date:p.valueDate,value:p.manualValue}:auto;
  const debt=p.paidOn?0:p.principal??null;
  const home=id.startsWith('co-')||id.startsWith('ca-')||id.startsWith('lagos-');
  const record=FINANCIALS[id]||{};
  const rent=unit==='NGN'?(p.rentStart<=month&&p.rentEnd>=month?p.annualRent/12:null):record.rent==null?null:num(record.rent);
  const service=!debt?0:p.fixedPrincipal?Math.min(debt,p.fixedPrincipal)+debt*p.apr/1200:p.biweekly?p.biweekly*26/12:p.monthly;
  return {id,p,val,debt,home,rent,service};
 });
 const target=document.getElementById('wealthMetrics'),rows=document.getElementById('wealthRows'),forecast=document.getElementById('wealthForecast');
 rows.replaceChildren();forecast.replaceChildren();
 if(!list.length){target.textContent='No private records available. Sign in and refresh.';return}
 const sum=(items,fn)=>items.reduce((s,r)=>s+fn(r),0);
 const known=list.filter(r=>r.val&&r.debt!=null);
 const total=sum(known,r=>r.val.value),borrowed=sum(known,r=>r.debt);
 const tile=(name,n,sub)=>'<div class="tile"><small>'+name+'</small><strong>'+n+'</strong><small>'+sub+'</small></div>';
 const income=list.filter(r=>r.home&&r.rent!=null&&r.debt!=null&&r.service!=null),rent=sum(income,r=>r.rent),service=sum(income,r=>r.service||0);
 target.innerHTML='<div class="tiles">'+tile('Market estimates',fmt(known.length?total:null),known.length+' of '+list.length+' valued')+tile('Estimated equity',fmt(known.length?total-borrowed:null),'Valued properties only')+tile('Loan to value',total?(100*borrowed/total).toFixed(1)+'%':'—','Valued properties only')+tile('All known debt',fmt(sum(list,r=>r.debt||0)),list.filter(r=>r.debt===0).length+' debt-free · '+list.filter(r=>r.debt==null).length+' unknown')+'</div>'+
 '<div class="wline"><h3>Rental cash flow</h3><small>'+income.length+' of '+list.filter(r=>r.home).length+' rentals with rent figures</small></div><div class="tiles">'+tile('Monthly gross rent',fmt(income.length?rent:null),'Annual leases spread over 12 months')+tile('After scheduled payments',fmt(income.length?rent-service:null),'Includes escrow · biweekly debits averaged over 12 months')+tile('Annualized remainder',fmt(income.length?(rent-service)*12:null),'At current rent and payment rates')+tile('After payoff',fmt(income.length?rent:null),'Monthly gross at current rent')+'</div><p><small>Before separate taxes, insurance, HOA, management, vacancies and maintenance. Excludes land payments. These figures are not net income.</small></p>';
 const budget={};
 for(const {id,p,home} of list){
  const r=FINANCIALS[id]||{};
  const input=budget[id]={};
  for(const field of ['rent','hoa','tax','maintenance','managementFee']){
   if(r[field]!=null&&r[field]!=='')input[field]=num(r[field]);
  }
  if(unit==='USD'){
   if(home&&LIVE_HOA_ACTUALS.has(id))input.hoa=LIVE_HOA_ACTUALS.get(id).value;
   if(!home&&LIVE_TAX_ACTUALS.has(id))input.tax=LIVE_TAX_ACTUALS.get(id).value;
  }
 }
 const section=document.createElement('section');
 section.id='independence';
 section.innerHTML='<h3>Financial independence</h3><small>First full month when rent covers recorded property costs and stays ahead through the forecast.</small>';
 if(globalThis.adexCoverage){
  const result=adexCoverage(plans,budget,now,unit);
  const lines=adexCoverageLines(result,unit);
  lines.forEach((line,i)=>{
   const item=document.createElement(line==='With supplemental income'?'h3':i===0?'strong':i===lines.length-1?'small':'p');
   item.textContent=line;
   section.append(item);
   if(i===1&&result?.ratio!=null){
    const meter=document.createElement('progress');
    meter.setAttribute('aria-label','Rental coverage of monthly expenses');
    meter.value=Math.min(result.ratio,1);meter.max=1;section.append(meter);
   }
  });
 }else section.append(' Refresh to load the forecast.');
 target.append(section);
 const plots=list.filter(r=>!r.home);
 if(plots.length)target.insertAdjacentHTML('beforeend','<p><b>Land ownership</b> · '+plots.filter(r=>r.p.paidOn).length+' of '+plots.length+' paid off · '+plots.filter(r=>r.p.holder==='trust').length+' reported in trust · '+plots.filter(r=>r.p.holder==='financier').length+' held by financiers</p>');
 const rate=document.getElementById('wealthRate');
 function draw(){
  if(!rate.value||!rate.checkValidity()){forecast.textContent='Enter an annual change from −20% to 20%.';return}
  forecast.innerHTML='<div class="tiles">'+[5,10,20].map(years=>{
   const end=new Date(month+'-01T12:00Z');end.setUTCFullYear(end.getUTCFullYear()+years);
   const remaining=r=>r.debt?scheduledLoan(r.p,end.toISOString().slice(0,7)+'-31').principal:0;
   const debt=sum(known,remaining),all=sum(list,remaining);
   const value=total*Math.pow(1+Number(rate.value)/100,years);
   return tile(years+' years · equity',fmt(known.length?value-debt:null),'All known debt '+fmt(all)+' · Principal reduction '+fmt(sum(list,r=>r.debt||0)-all));
  }).join('')+'</div>';
 }
 rate.oninput=draw;draw();
 for(const {id,p,val,debt} of list){
  const tr=rows.insertRow(),card=document.querySelector('[data-loan="'+id+'"]');
  const cell=x=>{const td=tr.insertCell();td.textContent=x;return td};
  cell(card?.querySelector('strong')?.textContent||id);
  const price=cell(val?fmt(val.value):'Value needed');
  if(val){const sub=document.createElement('small');sub.style.display='block';sub.textContent=val.source+' · '+val.date+(Date.parse(now)-Date.parse(val.date)>120*86400000?' · Review':'');price.append(sub)}
  if(p.autoValue?.county){
   const note=document.createElement('small');note.style.display='block';
   note.textContent='County reference · '+p.autoValue.county.year+' · '+fmt(p.autoValue.county.value);price.append(note);
  }
  cell(fmt(debt));cell(fmt(val&&debt!=null?val.value-debt:null));cell(val&&debt!=null?(100*debt/val.value).toFixed(1)+'%':'—');
  const btn=document.createElement('button');btn.type='button';btn.textContent='Edit';
  btn.onclick=()=>{
   if(!card)return;
   const search=document.getElementById('loanSearch'),group=document.getElementById('loanGroup');
   if(search)search.value='';if(group)group.value='';search?.oninput?.();
   card.hidden=false;card.querySelector('details:not(.principal-history)').open=true;
   card.querySelector('[data-market]')?.focus();card.scrollIntoView({block:'center'});
  };
  cell('').append(btn);
 }
}
function renderAcquisitions(only){
 renderSnowball();
 const summary=document.getElementById('biweeklySummary');
 if(summary){
  const loans=Object.values(plans).map(p=>globalThis.adexInterestSavings?.(p)).filter(Boolean);
  summary.hidden=!loans.length;
  if(loans.length){
   const total=loans.reduce((sum,l)=>sum+l.saved,0);
   summary.querySelector('strong').textContent=(total/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
   summary.querySelector('small').textContent=loans.length+' active mortgages · Remaining interest compared with monthly payments. Assumes two additional half-payments go to principal each year, six months apart. Actual savings depend on lender posting.';
  }
 }
 const catalog=[{"id":"co-townhouse","name":"Aurora Hoye Drive Colorado Townhouse","currency":"USD","group":"Rental"},{"id":"co-condo","name":"Aurora Oxford Place Colorado Condo","currency":"USD","group":"Rental"},{"id":"ca-sfh-fallbrook","name":"Fallbrook Single-Family Home","currency":"USD","group":"Rental"},{"id":"lagos-sterling-greenbay-apt7","name":"Sterling Cooperative Estate – Apartment 7","currency":"NGN","group":"Rental"},{"id":"lagos-ibudo-wura-house63","name":"Ibudo Wura – House 63","currency":"NGN","group":"Rental"},{"id":"pahrump-nv-232","name":"Pahrump, Nevada","currency":"USD","group":"Land"},{"id":"apache-az-464","name":"Apache County, Arizona (Arizona Park Estates Unit IV)","currency":"USD","group":"Land"},{"id":"navajo-az-10","name":"Navajo County, Arizona","currency":"USD","group":"Land"},{"id":"elko-nv-10a-1","name":"Elko County, Nevada (Parcel 007-12Q-011)","currency":"USD","group":"Land"},{"id":"elko-nv-10a-2","name":"Elko County, Nevada (Parcel 010-81H-024)","currency":"USD","group":"Land"},{"id":"iron-ut-113","name":"Garden Valley Ranchos Lot 1883 Unit 5, Beryl, UT 84714","currency":"USD","group":"Land"},{"id":"modena-ut-112","name":"Lot 3872 Garden Valley Ranchos #Unit 5, Modena, UT 84753 - Garden Valley Ranchos","currency":"USD","group":"Land"},{"id":"lancaster-ca-253","name":"Lancaster, CA (Parcel 3344-011-068)","currency":"USD","group":"Land"},{"id":"lancaster-ca-210","name":"Lancaster, CA (Parcel 3322-023-014)","currency":"USD","group":"Land"},{"id":"valencia-nm-rge-1","name":"Valencia County, NM (Rio Grande Estates)","currency":"USD","group":"Land"},{"id":"valencia-nm-rancho-215","name":"Valencia County, NM (Rancho Rio Grande)","currency":"USD","group":"Land"}];
 const metadata=[...(window.ADEX_DATA?.rentals||[]),...(window.ADEX_DATA?.lands||[])];
 const inventory=catalog.map(p=>({...p,...metadata.find(q=>q.id===p.id)}));
 const root=document.getElementById('acquisitionPlans');
 if(!root)return;
 if(!only)root.replaceChildren();
 const search=document.getElementById('loanSearch'),group=document.getElementById('loanGroup');
 function filter(){
  for(const card of root.children)card.hidden=!!((group?.value&&card.dataset.kind!==group.value)||!card.textContent.toLowerCase().includes((search?.value||'').trim().toLowerCase()));
 }
 if(search)search.oninput=filter;
 if(group)group.onchange=filter;
 for(const {id} of inventory){
  if(only&&only!==id)continue;
  const plan=plans[id],panel=document.createElement('article');
  panel.dataset.loan=id;
  if(only)root.querySelector('[data-loan="'+id+'"]').replaceWith(panel);else root.appendChild(panel);
  panel.style.cssText='border:1px solid #8093a555;border-radius:14px;padding:20px;border-top:3px solid #bc9656';
  const add=(tag,text,style='')=>{const el=document.createElement(tag);el.textContent=text;el.style.cssText=style;panel.appendChild(el);return el;};
  const property=inventory.find(p=>p.id===id);
  const title=property?.name||id;
  const currency=property?.currency==='NGN'?'NGN':'USD';
  const format=n=>new Intl.NumberFormat('en-US',{style:'currency',currency}).format(n);
  add('div',property?.group+' · '+currency,'letter-spacing:1px;font-size:11px;font-weight:700;margin-bottom:6px');
  add('strong',title,'font-size:17px;line-height:1.4;overflow-wrap:anywhere');
  if(!plan){add('p','Loan status unavailable. Reload after signing in.');continue;}
  const fallback=Number(FINANCIALS[id]?.mortgage)||((property.Mortgage?.period==='month'&&Number(property.Mortgage.amount))||null);
  const monthly=plan.paidOn?0:plan.monthly??fallback;
  const target=payoffMonth(plan);
  const displayDate=m=>new Date(m+'-01T12:00:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'});
  const regular=plan.regular||[];
  add('div',(regular.length&&!plan.paidOn?'Estimated balance':'Remaining balance')+(plan.asOf&&!plan.paidOn?' · '+plan.asOf:''),'margin-top:16px;font-size:12px;opacity:.8');
  add('div',plan.paidOn?format(0):plan.principal==null?'Not entered':(plan.approximate?'≈ ':'')+format(plan.principal),'font-size:22px;font-weight:700;margin:4px 0 12px');
  const metric=(label,value)=>{const r=add('div','','display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:14px;padding:6px 0');const b=document.createElement('b');b.textContent=value;r.append(label,b)};
  if(plan.paidOn){
   metric('Loan status','Paid off');
  }else{
   if(plan.lender)metric('Lender',plan.lender);
   if(plan.biweekly)metric('Every two weeks',format(plan.biweekly));
   if(plan.semiMonthly)metric('1st and 15th',format(plan.semiMonthly));
   metric(plan.fixedPrincipal?'Next estimated payment':plan.biweekly?'Two debits':'Monthly payment',monthly==null?'Not entered':format(plan.fixedPrincipal?Math.min(plan.fixedPrincipal,plan.principal)+plan.principal*plan.apr/1200:monthly));
   if(plan.lender){
    metric('Annual rate',plan.apr+'%');
    if(plan.dueBy)metric('Pay by','Day '+plan.dueBy);
    if(plan.fee)metric('Escrow included',format(plan.fee));
    if(plan.maturity)metric('Stated maturity',plan.maturity);
    if(plan.fixedPrincipal){
     metric('Fixed principal',format(plan.fixedPrincipal));
     add('small','Verify current principal against the bank statement if the projection differs from maturity.');
    }
    const savings=globalThis.adexInterestSavings?.(plan);
    if(savings){
     const {base,fast,saved,months}=savings;
     metric('Monthly payoff',displayDate(base.end));
     metric('Biweekly payoff',displayDate(fast.end));
     metric('Time saved',months+' months');
     metric('Monthly plan interest',format(base.interest/100));
     metric('Biweekly plan interest',format(fast.interest/100));
     metric('Estimated interest saved',format(saved/100));
     add('small','Forecast only. Extra debits are excluded from the balance until recorded as principal.');
    }
    if(plan.scheduleStart){
     metric('Original loan',format(plan.original));
     add('small','Based on the bank schedule from '+plan.scheduleStart+'. Payments are assumed on time.');
    }
   }
  }
  if(plan.annualRent){
   metric(plan.rentStart?'Annual gross rent':'Proposed annual rent',format(plan.annualRent));
   if(plan.rentStart)metric('Monthly rent equivalent',format(plan.annualRent/12));
   if(plan.rentNote)add('p',plan.rentNote,'font-size:13px;line-height:1.5');
  }
  if(plan.requiredPayment&&!plan.paidOn){
   metric('Required payment',format(plan.requiredPayment));
   metric('Recurring extra included',format(Math.max(0,monthly-plan.requiredPayment)));
   add('small','Record only amounts above the planned payment as extra principal.');
  }
  if(plan.snowball&&!plan.paidOn){
   metric('Original financing',format(plan.original));
   metric('Tax included',format(plan.taxIncluded));
   metric('Service fee',format(plan.fee-plan.taxIncluded));
   if(plan.nextDue)metric(plan.autopay?'Next autopay':'Next scheduled',plan.nextDue);
  }
  if(!plan.paidOn||plan.paidOn!==plan.confirmedOn)metric(plan.paidOn?'Paid off':plan.target?'Payoff target':'Estimated payoff',target?displayDate(target):plan.principal===0?'Confirm payoff':'Needs terms');
  const computed=payoffMonth({...plan,target:null});
  if(plan.target&&!plan.paidOn)metric('Estimated payoff',plan.principal===0?'Confirm payoff':computed?displayDate(computed):'Needs terms');
  if(plan.paidOn)add('small',(plan.confirmedOn===plan.paidOn?'Confirmed paid off as of ':'Paid off ')+plan.paidOn);
  if(!plan.paidOn){
   metric('Next deduction',plan.paused?'Paused':plan.principal===0?'Complete':plan.nextDue||'Check loan terms');
   if(plan.nextDue){
    const net=Math.round(plan.monthly*100)-Math.round((plan.fee||0)*100)-Math.round(Math.round(plan.principal*100)*plan.apr/1200);
    metric('Projected principal',format(Math.min(plan.principal,plan.fixedPrincipal&&plan.principal-plan.fixedPrincipal<=(regular.length+1)*.005?plan.principal:plan.fixedPrincipal||net/100)));
   }
  }
  if(regular.length){
   const history=add('details','','margin:8px 0;font-size:13px');
   const label=document.createElement('summary');label.textContent='Scheduled estimates ('+regular.length+')';label.style.cursor='pointer';history.append(label);
   for(const r of [...regular].reverse()){
    const entry=document.createElement('p');
    entry.textContent=r.date+' · Principal '+format(r.principal/100)+' · Interest '+format(r.interest/100)+(plan.lender?' · Escrow ':' · Fee ')+format(r.fee/100)+' · Balance '+format(r.balance/100);
    history.append(entry);
   }
  }
  const holders={'':'Unconfirmed',trust:'Adex Holdings Trust',financier:'Financier',other:'Other'};
  if(plan.acquired)metric('Purchased',plan.acquired);
  if(plan.cash)metric('Purchase method','Cash');
  if(id==='valencia-nm-rge-1'||id==='valencia-nm-rancho-215'){
   const small=id==='valencia-nm-rge-1';
   metric('Parcel ID',small?'1016026124054100690':'1015029264264141100');
   metric('County account',small?'R023098':'R016363');
   metric('Land area',small?'1 acre':'5 acres');
  }
  if(plan.otherMonthly!=null)metric('Other costs and reserves',format(plan.otherMonthly));
  if(plan.loanRef)metric('Loan ID',plan.loanRef);
  if(plan.downPayment)metric('Down payment',format(plan.downPayment));
  if(plan.purchasePrice)metric('Purchase price',format(plan.purchasePrice));
  if(plan.historyNote)add('small',plan.historyNote);
  metric('Deed holder (reported)',holders[plan.holder||'']);
  metric('Recording date',plan.deedOn||'Not entered');
  metric('Tax responsibility',plan.taxOn?'Owner · '+plan.taxOn:acquisitionIds.includes(id)?'Seller':'Confirm status');
  if(!plan.paidOn&&plan.monthly==null&&fallback)add('small','Payment from finance records. Enter loan terms to calculate payoff.','display:block;margin:6px 0');
  panel.dataset.kind=property.group;
  const edit=add('details','','margin-top:14px;border-top:1px solid #8093a544');
  const summary=document.createElement('summary');summary.textContent='Edit loan and milestones';summary.style.cssText='cursor:pointer;font-weight:600;padding:12px 0';edit.append(summary);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
  const terms={};
  for(const [key,label,type] of [['otherMonthly','Other costs and reserves per month','number'],['manualValue','Manual market value','number'],['valueDate','Valuation date','date'],['principal','Remaining balance','number'],['asOf','Balance as of','date'],['monthly','Loan payment incl. fee','number'],['fee','Monthly fees and included taxes','number'],['apr','Annual interest (%)','number'],['target','Payoff month override','month']]){
   const l=document.createElement('label'),input=document.createElement('input');
   l.style.cssText='display:block;margin:10px 0;font-size:13px';
   if(plan.fixedPrincipal&&key==='monthly'){input.readOnly=true;l.title='Original installment. Actual interest declines monthly.'}
   if(key==='otherMonthly'){
    const help=document.createElement('small');
    help.textContent='Include only costs missing elsewhere, such as vacancy, repairs, insurance outside escrow and management. Enter zero if none.';
    edit.append(help);
   }
   if(key==='manualValue')input.dataset.market='1';
   input.type=type;input.value=plan[key]??'';input.style.cssText='display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:9px;border:1px solid #8093a566;border-radius:8px;color:inherit;background:transparent';
   if(type==='number'){input.min='0';input.step=key==='apr'?'0.0001':'0.01';if(key==='apr')input.max='100'}
   if(type==='date')input.max=today;
   input.oninput=()=>dirty();l.append(key==='monthly'&&plan.fixedPrincipal?'Initial installment':key==='monthly'&&plan.requiredPayment?'Planned total including recurring extra':label,input);edit.append(l);terms[key]={input,label,type};
  }
  if(!plan.anchor&&!plan.paidOn){
   const input=document.createElement('input'),l=document.createElement('label');
   input.type='number';input.required=true;input.min=1;input.max=31;input.step=1;input.value=plan.paymentDay??15;
   input.oninput=()=>dirty();l.append('Scheduled day of month ',input);edit.append(l);
   terms.paymentDay={input,label:'Payment day',type:'number'};
  }
  const pauseLabel=document.createElement('label'),pause=document.createElement('input');
  pause.type='checkbox';pause.checked=!!plan.paused;pause.style.cssText='width:18px;height:18px;margin-right:8px';
  pause.onchange=()=>dirty();pauseLabel.append(pause,'Pause monthly deductions');edit.append(pauseLabel);
  const hint=document.createElement('p');hint.style.fontSize='13px';hint.textContent=plan.biweekly&&plan.anchor?'Principal is estimated on the second scheduled debit each month.':plan.fixedPrincipal?'Fixed principal plus estimated interest on the outstanding balance.':'Enter the full payment and include escrow or other nonprincipal charges in the fees field. Scheduled estimates use day '+(plan.paymentDay||15)+' of each month. For an unknown payoff date, use the confirmation date.';edit.append(hint);
  const extras=plan.extras||[],active=extras.filter(e=>!e.reversedAt);
  if(active.length)metric('Extra principal recorded',format(active.reduce((sum,e)=>sum+e.cents,0)/100));
  const box=add('details','','margin-top:12px;border-top:1px solid #8093a544');
  box.className='principal-history';
  const within=(tag,text,style='')=>{const node=add(tag,text,style);box.append(node);return node};
  const canPay=!plan.paidOn&&plan.principal>0&&plan.asOf;
  within('summary',canPay?'Record extra principal'+(extras.length?' · History':''):'Principal payments','cursor:pointer;padding:12px 0;font-weight:700');
  const note=within('p','','font-size:13px;line-height:1.5;margin:4px 0 10px');
  note.textContent=canPay?'Record only extra principal already paid and not included in this balance. No money is sent.':plan.paidOn?'Payoff confirmed.':plan.principal===0?'Zero balance. Confirm payoff in the milestones below.':'Enter a balance and statement date under Edit loan and milestones first.';
  const feedback=within('div','','font-size:14px;line-height:1.5');
  feedback.setAttribute('role','status');
  let busy=false;
  const persist=async(data)=>{
   if(busy)return;
   if(!save.disabled){feedback.textContent='Save your loan edits first.';return}
   busy=true;box.setAttribute('aria-busy','true');
   try{
    const r=await fetch(milestoneUrl,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify({...data,id,revision:plan.revision})});
    const saved=await r.json();
    if(!r.ok){
     if(saved.duplicate&&!data.confirmDuplicate&&confirm('The same date and amount are already recorded. Confirm a second, separate payment?')){
      busy=false;return await persist({...data,confirmDuplicate:true});
     }
     feedback.textContent=saved.error||'Unable to save. Reload and verify the balance.';return;
    }
    if(!saved.revision||!saved.extras||saved.revision===plan.revision)throw Error();
    plans[id]=saved;
    renderAcquisitions(id);
    const updated=root.querySelector('[data-loan="'+id+'"] .principal-history');
    updated.open=true;
    updated.querySelector('[role=status]').textContent=data.action==='extra'?'Payment recorded.':'Payment reversed.';
   }catch{feedback.textContent='Save not confirmed. Reload and check history before retrying.'}
   finally{busy=false;box.removeAttribute('aria-busy')}
  };
  if(canPay){
   const field=(label,type)=>{
    const l=within('label',label,'display:block;font-size:13px;margin:8px 0');
    const x=document.createElement('input');x.type=type;x.required=true;
    x.style.cssText='display:block;margin:4px 0;padding:9px;width:100%;box-sizing:border-box;color:inherit;background:transparent;border-radius:8px;border:1px solid #8093a588';
    l.append(x);return x;
   };
   const amount=field('Additional principal ('+currency+')','number'),date=field('Payment date','date');
   amount.min='0.01';amount.step='0.01';amount.max=String(plan.principal);
   date.min=plan.asOf;date.max=today;date.value=today;
   const preview=within('p','','font-size:14px;line-height:1.6;font-weight:600');preview.setAttribute('aria-live','polite');
   const show=()=>{
    preview.textContent='';
    if(!amount.checkValidity()||!date.checkValidity())return;
    const remaining=(Math.round(plan.principal*100)-Math.round(amount.valueAsNumber*100))/100;
    const estimate=payoffMonth({...plan,target:null,principal:remaining,asOf:date.value});
    preview.textContent='New balance '+format(remaining)+' · '+(remaining===0?'Confirm payoff separately':estimate?'Estimated payoff '+displayDate(estimate):'Enter monthly payment and APR to estimate payoff');
   };
   amount.oninput=date.oninput=show;
   const record=within('button','Record payment','padding:10px 14px;border:0;background:#176655;color:white;border-radius:8px;cursor:pointer');
   record.type='button';
   record.onclick=()=>{
    if(!amount.reportValidity()||!date.reportValidity()||busy)return;
    show();
    if(confirm(title+'\\nRecord '+format(amount.valueAsNumber)+' extra principal on '+date.value+'?\\n'+preview.textContent))persist({action:'extra',amount:amount.valueAsNumber,date:date.value});
   };
  }
  if(extras.length){
   within('h4','Payment history','margin:14px 0 6px');
   for(const e of [...extras].reverse()){
    const row=within('div',e.date+' · '+format(e.cents/100)+(e.reversedAt?' · Reversed':' · Balance '+format((e.before-e.cents)/100)),'font-size:13px;padding:8px 0;border-top:1px solid #8093a544');
    if(!plan.paidOn&&active.at(-1)===e&&e.date===plan.asOf&&Math.round(plan.principal*100)===e.before-e.cents){
     const undo=document.createElement('button');undo.type='button';undo.textContent='Reverse latest entry';undo.style.cssText='display:block;margin-top:6px;cursor:pointer';
     undo.onclick=()=>{if(!busy&&confirm(title+' · Reverse this entry and restore '+format(e.before/100)+'?'))persist({action:'reverse',entry:e.id})};row.append(undo);
    }
   }
  }
  const holder=document.createElement('select');
  for(const [value,name] of Object.entries(holders))holder.add(new Option(name,value));
  holder.value=plan.holder||'';
  holder.onchange=()=>dirty();
  const holderLabel=document.createElement('label');
  holderLabel.append('Reported deed holder ',holder);
  edit.append(holderLabel);
  const fields=[['paidOn',plan.confirmedOn===plan.paidOn&&plan.paidOn?'Paid off (confirmed as of)':'Paid off'],['deedOn','Recording date known'],['taxOn','I pay property taxes']];
  const controls={};
  for(const [name,label] of fields){
   const row=add('div','','display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:12px 0;border-top:1px solid #8093a544');
   edit.append(row);
   const l=document.createElement('label'),cb=document.createElement('input'),date=document.createElement('input');
   cb.type='checkbox';cb.checked=!!plan[name];cb.style.cssText='width:18px;height:18px;accent-color:#287665;margin:0 9px 0 0';
   l.style.cssText='display:flex;align-items:center;margin:0;font-size:14px';l.append(cb,label);
   date.type='date';date.max=today;date.min='2000-01-01';date.value=plan[name]||'';date.hidden=!cb.checked;
   date.style.cssText='width:145px;padding:7px;border:1px solid #8093a566;border-radius:8px;color:inherit;background:transparent;color-scheme:light dark';
   date.setAttribute('aria-label',title+' '+label+' date');row.append(l,date);
   controls[name]={cb,date,label};
   cb.onchange=()=>{date.hidden=!cb.checked;if(cb.checked&&!date.value)date.value=today;dirty()};
   date.oninput=()=>dirty();
  }
  const msg=add('div','','font-size:13px;line-height:1.5;margin:8px 0');msg.setAttribute('role','status');
  const save=add('button','Save changes','padding:11px 16px;border-radius:8px;background:#176655;color:white;font-weight:600;border:none;cursor:pointer');
  edit.append(msg,save);save.type='button';save.disabled=true;
  const dirty=()=>{save.disabled=false;msg.textContent='Changes have not been saved.'};
  save.onclick=async()=>{
   if(busy)return;
   const data={id,revision:plan.revision},changes=[];
   for(const [k,{input,label,type}] of Object.entries(terms)){
    if(!input.checkValidity()){msg.textContent='Check '+label;return}
    data[k]=!input.value?null:type==='number'?Number(input.value):input.value;
    if(data[k]!== (plan[k]??(k==='paymentDay'?15:null)))changes.push(label+' — '+(data[k]??'clear'));
   }
   if(controls.paidOn.cb.checked&&data.principal===0&&!data.asOf)data.asOf=controls.paidOn.date.value;
   if(data.principal!==null&&!data.asOf){msg.textContent='Enter the balance date.';return}
   for(const [k,{cb,date,label}] of Object.entries(controls)){
    if(cb.checked&&(!date.value||!date.checkValidity())){msg.textContent='Enter a valid date through today for '+label+'.';return}
    data[k]=cb.checked?date.value:null;
    if(data[k]!==plan[k])changes.push(label+' — '+(data[k]||'clear confirmation'));
   }
   if((data.manualValue===null)!==(data.valueDate===null)||data.manualValue===0){msg.textContent='Enter a positive value and date or clear both.';return}
   data.holder=holder.value||null;
   if(data.holder!==(plan.holder||null))changes.push('Deed holder — '+holders[holder.value]);
   data.paused=pause.checked;
   if(data.paused!==!!plan.paused)changes.push(data.paused?'Pause deductions':'Resume next month');
   if(!changes.length){msg.textContent='No changes.';return}
   if(acquisitionIds.includes(id)&&data.taxOn&&(!data.paidOn||data.taxOn<data.paidOn)){msg.textContent='Confirm payoff on or before the tax transfer date.';return}
   if(!confirm(title+'\n\n'+changes.join('\n')+'\n\nSave these changes to the dashboard and reminders?'))return;
   busy=true;save.disabled=true;msg.textContent='Saving…';
   try{
    const r=await fetch(milestoneUrl,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify(data)});
    if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Save failed. Check your sign-in and retry.');
    const saved=await r.json();
    if(!saved.revision||saved.paidOn!==data.paidOn||(saved.holder??null)!==data.holder)throw Error('Reload to verify the change.');
    plans[id]=saved;
    renderAcquisitions(id);
    const updated=root.querySelector('[data-loan="'+id+'"]');
    updated.querySelector('details:not(.principal-history)').open=true;
    updated.querySelector('details:not(.principal-history) [role=status]').textContent='Saved. Monitoring may take a minute to update.';
    renderTable();renderHOATable();
   }catch(e){busy=false;msg.textContent=e.message;save.disabled=false;}
  };
 }
 filter();
 renderWealth();
}
let COUNTY_TAX_ACTUALS = new Map();
let HOA_ASSESSMENT_ACTUALS = new Map();
async function loadCountyTaxActuals() {
  if (document.body?.dataset?.page !== "finance") return;
  try {
    const response = await fetch("/api/finance-api/financials?view=tax-snapshots", {cache:"no-store"});
    if (!response.ok) throw new Error("County registry unavailable");
    const data = await response.json();
    COUNTY_TAX_ACTUALS = new Map((data.properties || [])
      .filter(p => p.taxBillDetails?.annualAssessment != null &&
        p.taxBillDetails?.amountType !== "user_estimate" &&
        Number.isFinite(Number(p.taxBillDetails.annualAssessment)))
      .map(p => [p.propertyId, Number(p.taxBillDetails.annualAssessment)]));
  } catch (err) { console.warn("County tax actuals unavailable; using stored finance values",err); }
}
async function loadHOAAssessments() {
  if (document.body?.dataset?.page !== "finance") return;
  try {
    const res = await fetch("/api/finance-api/financials?view=hoa-snapshots",{cache:"no-store"});
    if (!res.ok) throw new Error("HOA registry unavailable");
    const data = await res.json();
    HOA_ASSESSMENT_ACTUALS = new Map((data.accounts||[])
      .filter(a => Number.isFinite(a.monthlyAssessment) && a.monthlyAssessment >= 0 && a.assessmentSource !== "not verified")
      .map(a => [({ "aurora-oxford-co":"co-condo", "aurora-hoye-co":"co-townhouse", "fallbrook-ca":"ca-sfh-fallbrook" })[a.propertyId] || a.propertyId,a.monthlyAssessment]));
  } catch(err) {console.warn("HOA assessment registry unavailable; retaining finance values",err);}
}
let LIVE_HOA_ACTUALS=new Map();
let LIVE_TAX_ACTUALS=new Map();
function monitorMonth(month){return month||getActiveMonth()||new Date().toISOString().slice(0,7);}
function applyLiveMonitorSummary(summary){

  LIVE_HOA_ACTUALS=new Map();LIVE_TAX_ACTUALS=new Map();
  for(const r of summary.records){if(!r.fresh)continue;
    if(r.kind==='hoa'&&Number.isFinite(r.monthlyAssessment)&&r.dueDate)LIVE_HOA_ACTUALS.set(r.financeId,{value:r.monthlyAssessment,month:r.dueDate.slice(0,7),observedAt:r.observedAt});
    if(r.kind==='tax'&&r.assessmentScope!=='base_tax_only'&&Number.isFinite(r.annualAssessment)&&r.taxYear)LIVE_TAX_ACTUALS.set(r.financeId,{value:r.annualAssessment,taxYear:r.taxYear,observedAt:r.observedAt});
  }
  renderTable();renderHOATable();
}
function monthlyHOAFor(property,record,month) {
  const live=LIVE_HOA_ACTUALS.get(property?.id);
  if(live?.month===monitorMonth(month)&&(!live.observedAt||Date.now()-Date.parse(live.observedAt)<=48*3600000))return live.value;
  return HOA_ASSESSMENT_ACTUALS.has(property?.id)
    ? HOA_ASSESSMENT_ACTUALS.get(property.id) : num(record.hoa);
}
function paymentNotes(f){
 const lines=[];
 if(f.debit)lines.push(usd(f.debit)+' every two weeks',usd(f.debit*2)+' for two debits');
 if(f.escrow)lines.push(usd((f.debit?f.debit*2:f.mortgage)-f.escrow)+' principal + interest',usd(f.escrow)+' escrow included');
 if(f.included)lines.push(usd(f.included)+' tax included');
 return lines.map(line=>'<div style="font-size:0.85em;font-weight:400">'+line+'</div>').join('');
}
function annualTaxFor(property,record,month){
  const f=adjustedRecord(property?.id,record,month);
  if(f.escrow)return 0;
  return Math.max(0,assessedTax(property,record,month)-12*(f.included||0));
}
function assessedTax(property, record,month) {
  if(sellerPays(property?.id,month))return 0;
  const live=LIVE_TAX_ACTUALS.get(property?.id),period=monitorMonth(month);
  if(live&&(!live.observedAt||Date.now()-Date.parse(live.observedAt)<=48*3600000)){const years=live.taxYear.split('/');if(years.length===1?period.slice(0,4)===years[0]:period>=years[0]+'-07'&&period<=years[1]+'-06')return live.value;}
  return COUNTY_TAX_ACTUALS.has(property?.id)
    ? COUNTY_TAX_ACTUALS.get(property.id) : num(record.tax);
}

/* ---------------- PROPERTY MULTI-SELECT HELPERS ---------------- */

function selectAllProperties() {
  const sel = $("propertySelect");
  if (!sel) return;

  Array.from(sel.options).forEach((o) => (o.selected = true));
  onPropertySelect();
}

function clearAllProperties() {
  const sel = $("propertySelect");
  if (!sel) return;

  Array.from(sel.options).forEach((o) => (o.selected = false));
  onPropertySelect();
}

/* ---------------- FORM LOADER ---------------- */

function loadFinancialsIntoForm(propertyId) {
  const f = FINANCIALS[propertyId] || {};

  // 🔁 Backward compatibility for old KV records
  const hoa = f.hoaInfo || {
    company: f.hoaCompany ?? "",
    website: f.hoaWebsite ?? "",
    phone: f.hoaPhone ?? "",
    email: f.hoaEmail ?? ""
  };

  if ($("editId")) $("editId").value = propertyId;
  if ($("rent")) $("rent").value = f.rent ?? "";
  if ($("mortgage")) $("mortgage").value = f.mortgage ?? "";
  if ($("hoa")) $("hoa").value = f.hoa ?? "";

  if ($("hoaCompany")) $("hoaCompany").value = hoa.company ?? "";
  if ($("hoaWebsite")) $("hoaWebsite").value = hoa.website ?? "";
  if ($("hoaPhone")) $("hoaPhone").value = hoa.phone ?? "";
  if ($("hoaEmail")) $("hoaEmail").value = hoa.email ?? "";

  if ($("maintenance")) $("maintenance").value = f.maintenance ?? "";
  if ($("tax")) $("tax").value = f.tax ?? "";
  if ($("rentStart")) $("rentStart").value = f.rentStartDate ?? "";
  if ($("rentEnd")) $("rentEnd").value = f.rentEndDate ?? "";
  if ($("deposit")) $("deposit").value = f.deposit ?? "";

  renderMaintenanceActuals(propertyId);
}

/* ---------------- MAINTENANCE ACTUALS ---------------- */

function renderMaintenanceActuals(propertyId) {
  const list = $("maintenanceList");
  if (!list) return;

  const actuals = FINANCIALS[propertyId]?.maintenanceActuals || {};

  if (!Object.keys(actuals).length) {
    list.innerHTML = "<em>No monthly maintenance recorded</em>";
    return;
  }

  list.innerHTML = Object.entries(actuals)
    .sort()
    .map(([month, amount]) => `<div>${month}: ${usd(amount)}</div>`)
    .join("");
}

function saveMaintenanceActual() {
  const propertyId =
    $("editId")?.value ||
    Array.from($("propertySelect")?.selectedOptions || []).map((o) => o.value)[0];

  const month = $("maintMonth")?.value;
  const amount = num($("maintAmount")?.value);

  if (!propertyId || !month) {
    alert("Select property and month");
    return;
  }

  FINANCIALS[propertyId] ||= {};
  FINANCIALS[propertyId].maintenanceActuals ||= {};
  FINANCIALS[propertyId].maintenanceActuals[month] = amount;

  renderMaintenanceActuals(propertyId);
}

/* ---------------- LEASE RISK ---------------- */

function leaseRiskChip(endDate) {
  if (!endDate) return "—";

  const today = new Date();
  const end = new Date(endDate);
  const days = Math.ceil((end - today) / 86400000);

  if (days < 0) return `<span class="riskChip risk-expired">Expired</span>`;
  if (days <= 30) return `<span class="riskChip risk-30">30d</span>`;
  if (days <= 60) return `<span class="riskChip risk-60">60d</span>`;
  if (days <= 90) return `<span class="riskChip risk-90">90d</span>`;
  return `<span class="riskChip risk-safe">Active</span>`;
}

function leaseBadge(end) {
  const d = daysUntil(end);
  if (d == null) return "—";
  if (d <= 30) return `<span class="badge red">30d</span>`;
  if (d <= 60) return `<span class="badge orange">60d</span>`;
  if (d <= 90) return `<span class="badge yellow">90d</span>`;
  return `<span class="badge green">Active</span>`;
}

/* ---------------- ACCESS ---------------- */

async function bootstrapFinance() {
  try {
    const res = await fetch(FINANCE_BOOTSTRAP, {
      credentials: "include"
    });

    if (!res.ok) throw new Error("Access denied");

    const data = await res.json();
    READ_ONLY = !Array.isArray(data.roles) || !data.roles.includes("admin");

  } catch (err) {
    console.warn("Finance bootstrap blocked by Access. Falling back to read-only.");
    READ_ONLY = true;
  }
}
/* ---------------- PROPERTY LOADING ---------------- */

function loadProperties() {
  if (!window.ADEX_DATA) {
    console.warn("ADEX_DATA missing — continuing with empty property list");
    PROPERTIES = [];
    return;
  }

  const rentals = window.ADEX_DATA.rentals || [];
  const lands = window.ADEX_DATA.lands || [];

  PROPERTIES = [...rentals, ...lands].filter(
    (p) => ["US", "USA"].includes((p.country || "").toUpperCase())
  );
}

/* ---------------- FINANCIAL STORAGE ---------------- */
async function loadFinancials() {
  try {
    const res = await fetch(FINANCE_GET, { credentials: "include" });

    const text = await res.text();
    let json;

    try {
      json = JSON.parse(text);
    } catch {
      console.error("Finance API returned non-JSON:", text);
      FINANCIALS = {};
      return;
    }

    if (!res.ok || json.ok === false) {
      console.error("Finance API error:", json);
      FINANCIALS = {};
      return;
    }

FINANCIALS = json.financials || {};

Object.values(FINANCIALS).forEach((f) => {
  f.maintenanceActuals ||= {};

  if (
    !f.hoaInfo ||
    (!f.hoaInfo.company &&
     !f.hoaInfo.website &&
     !f.hoaInfo.phone &&
     !f.hoaInfo.email)
  ) {
    f.hoaInfo = {
      company: f.hoaCompany ?? null,
      website: f.hoaWebsite ?? null,
      phone: f.hoaPhone ?? null,
      email: f.hoaEmail ?? null
    };
  }
});

  } catch (err) {
    console.error("Finance load failed:", err);
    FINANCIALS = {};
  }
}
/* ---------------- SELECTOR ---------------- */

function renderPropertySelector() {
  const sel = $("propertySelect");
  if (!sel) return;

  sel.innerHTML = "";

  // On single-select pages (financials.html), a placeholder is helpful
  const page = document.body?.dataset?.page;
  if (page === "financials") {
    const ph = document.createElement("option");
    ph.value = "";
    ph.textContent = "Select property…";
    sel.appendChild(ph);
  }

  PROPERTIES.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.state ? `${p.name} (${p.state})` : p.name;
    sel.appendChild(opt);
  });
}

function onPropertySelect() {
  const sel = $("propertySelect");
  if (!sel) return;

  const values = Array.from(sel.selectedOptions).map((o) => o.value).filter(Boolean);
  SELECTED = new Set(values);

  if (values.length === 1) loadFinancialsIntoForm(values[0]);
  else if(PAGE==="financials")loadFinancialsIntoForm("");
  if(PAGE==="financials")document.getElementById("saveEntry").disabled=READ_ONLY||values.length!==1;
  if(PAGE==="financials")$("saveStatus").textContent=READ_ONLY?"Read-only access.":values.length?"Review the selected property before saving.":"Select a property to load its financials.";

  renderTable();
  renderHOATable();
}

function bindFinancialsSelect() {
  const sel = $("propertySelect");
  if (!sel) return;

  sel.addEventListener("change", () => {
    onPropertySelect();
  });
}

/* ---------------- CALCULATIONS ---------------- */

function annualize(value, period) {
  if (!value) return 0;
  if (period === "month") return value * 12;
  return value;
}

function computeAnnualPL(property, record = {}) {
  const rentAnnual =
    annualize(record.rent, "year") ||
    annualize(property.rent?.amount, property.rent?.period);

  const mortgageAnnual =
    annualize(record.mortgage, "year") ||
    annualize(property.Mortgage?.amount, property.Mortgage?.period);

  const hoaAnnual =
    annualize(record.hoa, "year") ||
    annualize(property.HOA?.amount, property.HOA?.period);

  const maintenanceAnnual = annualize(record.maintenance, "year");

  const taxAnnual = sellerPays(property?.id)?0:
    annualize(record.tax, "year") ||
    annualize(property.Taxes?.amount, property.Taxes?.period);

  const expensesAnnual = mortgageAnnual + hoaAnnual + maintenanceAnnual + taxAnnual;

  return {
    rentAnnual,
    mortgageAnnual,
    hoaAnnual,
    maintenanceAnnual,
    taxAnnual,
    expensesAnnual,
    netAnnual: rentAnnual - expensesAnnual,
    cashFlowMonthly: (rentAnnual - expensesAnnual) / 12
  };
}

function computeMonthlyPL(property, record = {}, month) {
  record=adjustedRecord(property.id,record,month);
  const rent = num(record.rent);
  const mortgage = num(record.mortgage);
  const hoa = monthlyHOAFor(property, record,month);
  const tax = annualTaxFor(property, record,month) / 12;

  const maintenance =
    record.maintenanceActuals?.[month] ??
    record.maintenance ??
    0;

  const maintenanceVal = num(maintenance);
  const expenses = mortgage + hoa + tax + maintenanceVal;

  return {
    rent,
    mortgage,
    hoa,
    maintenance: maintenanceVal,
    tax,
    expenses,
    net: rent - expenses
  };
}
/* ---------------- DSCR ---------------- */

function computeDSCR(record = {}) {
  const rent = num(record.rent);
  const mortgage = num(record.mortgage);
  const hoa = num(record.hoa);
  const tax = num(record.tax) / 12;
  const maintenance = num(record.maintenance);

  const operatingIncome = rent;
  const debtService = mortgage + hoa + tax + maintenance;

  if (debtService === 0) return null;

  return operatingIncome / debtService;
}

/* ---------------- PORTFOLIO STRESS ---------------- */

function computePortfolioStress(property, record = {}) {
  let score = 0;

  const dscr = computeDSCR(record);

  if (dscr !== null) {
    if (dscr < DSCR_CONFIG.caution) {
      score += PORTFOLIO_STRESS_CONFIG.dscrFail;
    } else if (dscr < DSCR_CONFIG.healthy) {
      score += PORTFOLIO_STRESS_CONFIG.dscrCaution;
    }
  }

  const monthlyNet =
    num(record.rent) -
    (num(record.mortgage) +
     num(record.hoa) +
     num(record.tax) / 12 +
     num(record.maintenance));

  if (monthlyNet < 0) {
    score += PORTFOLIO_STRESS_CONFIG.negativeCash;
  }

  const days = daysUntil(record.rentEndDate);
  if (days !== null && days <= 90) {
    score += PORTFOLIO_STRESS_CONFIG.leaseRisk;
  }

  return score;
}
/* ---------------- TABLE + MODAL ---------------- */

function openPropertyModal(property) {
  const f = adjustedRecord(property.id,FINANCIALS[property.id]||{});

  const rent = num(f.rent);
  const mortgage = num(f.mortgage);
  const hoa = monthlyHOAFor(property, f);
  const maintenance = num(f.maintenance);
  const tax = annualTaxFor(property, f) / 12;

  const expenses = mortgage + hoa + maintenance + tax;
  const monthlyNet = rent - expenses;
  const annualNet = monthlyNet * 12;

  $("modalTitle").textContent = property.name;

  $("modalContent").innerHTML = `
    <div class="modalGrid">
      <div class="modalItem"><div class="modalLabel">Monthly Rent</div><div class="modalValue">${usd(rent)}</div></div>
      <div class="modalItem"><div class="modalLabel">Security Deposit</div><div class="modalValue">${usd(f.deposit || 0)}</div></div>
      <div class="modalItem"><div class="modalLabel">Loan · monthly average</div><div class="modalValue">${usd(mortgage)}${paymentNotes(f)}</div></div>
      <div class="modalItem"><div class="modalLabel">HOA</div><div class="modalValue">${usd(hoa)}</div></div>
      <div class="modalItem"><div class="modalLabel">Maintenance</div><div class="modalValue">${usd(maintenance)}</div></div>
      <div class="modalItem"><div class="modalLabel">Additional taxes</div><div class="modalValue">${usd(tax)}</div></div>
      <div class="modalItem"><div class="modalLabel">Total Monthly Expenses</div><div class="modalValue">${usd(expenses)}</div></div>
      <div class="modalItem"><div class="modalLabel">Monthly Cash Flow</div><div class="modalValue ${monthlyNet >= 0 ? "pos" : "neg"}">${usd(monthlyNet)}</div></div>
      <div class="modalItem"><div class="modalLabel">Annual P&L</div><div class="modalValue ${annualNet >= 0 ? "pos" : "neg"}">${usd(annualNet)}</div></div>
      <div class="modalItem">
        <div class="modalLabel">Lease Term</div>
        <div class="modalValue">
          ${f.rentStartDate || "—"} → ${f.rentEndDate || "—"}
          <div style="margin-top:6px">${leaseRiskChip(f.rentEndDate)}</div>
        </div>
      </div>
    </div>
  `;

  if ($("propertyModal").showModal) $("propertyModal").showModal();
  else $("propertyModal").style.display = "block";
}

function closePropertyModal() {
  const m = $("propertyModal");
  if (!m) return;
  if (m.close) m.close(); else m.style.display = "none";
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePropertyModal();
});

function renderTable() {
  renderWealth();
  const body = $("financeBody");
  if (!body) return; // financials.html does not have the table

  body.innerHTML = "";

  const month = getActiveMonth();
  const isMonthly = Boolean(month);

  // If nothing selected on finance page, show all (so the dashboard never looks empty)
  const selectedIds =
    SELECTED.size > 0 ? Array.from(SELECTED) : PROPERTIES.map((p) => p.id);

  const totals = { rent: 0, expenses: 0, net: 0, deposits: 0 };

  PROPERTIES.filter((p) => selectedIds.includes(p.id)).forEach((p) => {
   const f = adjustedRecord(p.id,FINANCIALS[p.id]||{},month);
   const stressScore = computePortfolioStress(p, {...f, hoa: monthlyHOAFor(p,f), tax: annualTaxFor(p, f)});

const stressDisplay =
  stressScore >= 4
    ? `<span class="neg">High</span>`
    : stressScore >= 2
    ? `<span class="warn">Moderate</span>`
    : `<span class="pos">Low</span>`;


    let rentVal = 0, mortgageVal = 0, hoaVal = 0, maintVal = 0, taxVal = 0, expensesVal = 0, netVal = 0, annualNetVal = 0;

    if (isMonthly) {
      const pl = computeMonthlyPL(p, f, month);
      rentVal = pl.rent;
      mortgageVal = pl.mortgage;
      hoaVal = pl.hoa;
      maintVal = pl.maintenance;
      taxVal = pl.tax;
      expensesVal = pl.expenses;
      netVal = pl.net;
      annualNetVal = pl.net * 12;
    } else {
      // For the breakdown table, keep the monthly components from KV (what your UI expects)
      rentVal = num(f.rent);
      mortgageVal = num(f.mortgage);
      hoaVal = monthlyHOAFor(p, f);
      maintVal = num(f.maintenance);
      taxVal = annualTaxFor(p, f) / 12;
      expensesVal = mortgageVal + hoaVal + maintVal + taxVal;
      netVal = rentVal - expensesVal;
      annualNetVal = netVal * 12;
    }

    totals.rent += rentVal;
    totals.expenses += expensesVal;
    totals.net += netVal;
    totals.deposits += num(f.deposit);
      const dscr = computeDSCR({...f, hoa: monthlyHOAFor(p,f), tax: annualTaxFor(p, f)});
      const dscrDisplay =
  dscr === null
    ? "—"
    : `<span class="${
        dscr >= DSCR_CONFIG.healthy
          ? "pos"
          : dscr >= DSCR_CONFIG.caution
          ? "warn"
          : "neg"
      }">${dscr.toFixed(2)}</span>`;

    const tr = document.createElement("tr");
     
    tr.style.cursor = "pointer";
    tr.onclick = () => openPropertyModal(p);
    tr.tabIndex = 0;
    tr.onkeydown = e => { if(e.target===tr && e.key==='Enter')openPropertyModal(p) };

    tr.innerHTML = `
  <td>${p.name}</td>
  <td>${usd(rentVal)}</td>
  <td>${usd(mortgageVal)}${paymentNotes(f)}</td>
  <td>${usd(hoaVal)}</td>
  <td>${usd(maintVal)}</td>
  <td>${sellerPays(p.id,month)?"Seller pays":f.escrow?"In escrow":usd(taxVal)}</td>
  <td>${usd(expensesVal)}</td>
  <td class="${netVal >= 0 ? "pos" : "neg"}">${usd(netVal)}</td>
  <td class="${annualNetVal >= 0 ? "pos" : "neg"}">${usd(annualNetVal)}</td>
  <td>${usd(f.deposit || 0)}</td>
  <td>
    ${f.rentStartDate || "—"} → ${f.rentEndDate || "—"}
    <div style="margin-top:4px">${leaseRiskChip(f.rentEndDate)}</div>
  </td>
  <td>${dscrDisplay}</td>
  <td>${stressDisplay}</td>
  <td>
    ${READ_ONLY ? `
  <a href="/financials.html?property=${encodeURIComponent(p.id)}"
     onclick="event.stopPropagation()"
     class="lockLink"
     title="View financials (read-only)">
     🔒
  </a>
` : `
  <a href="/financials.html?property=${encodeURIComponent(p.id)}"
     onclick="event.stopPropagation()"
     class="editLink">
     Edit
  </a>
`}
  </td>
`;
    body.appendChild(tr);
  });

  if ($("totalRent")) $("totalRent").textContent = usd(totals.rent);
  if ($("totalExpenses")) $("totalExpenses").textContent = usd(totals.expenses);
  if ($("totalNet")) $("totalNet").textContent = usd(totals.net);

  if ($("kpiRent")) $("kpiRent").textContent = usd(totals.rent);
  if ($("kpiExpenses")) $("kpiExpenses").textContent = usd(totals.expenses);
  if ($("kpiNet")) {
  $("kpiNet").textContent = usd(totals.net);
  $("kpiNet").className = totals.net >= 0 ? "pos" : "neg";
}

if ($("kpiAnnual")) {
  const annual = totals.net * 12;
  $("kpiAnnual").textContent = usd(annual);
  $("kpiAnnual").className = annual >= 0 ? "pos" : "neg";
}
/* ---- CASH RUNWAY GAUGE ---- */
const cashReserves = num($("reserveInput")?.value);
const runway = computeRunway(cashReserves, totals.net);

const fill = $("runwayFill");
const text = $("kpiRunwayText");

if (fill && text) {
  if (runway === null) {
    fill.style.width = "100%";
    fill.className = "pos";
    text.textContent = "Positive Cash Flow";
    text.className = "pos";
  } else {
    const capped = Math.min(runway, 24);
    const percent = (capped / 24) * 100;

    fill.style.width = `${percent}%`;
    fill.className =
      runway >= 12 ? "pos" :
      runway >= 6  ? "warn" :
                     "neg";

    text.textContent = `${runway} months runway`;
    text.className =
      runway >= 12 ? "pos" :
      runway >= 6  ? "warn" :
                     "neg";
}
}

  if ($("kpiDeposits")) $("kpiDeposits").textContent = usd(totals.deposits);
 if ($("kpiDSCR")) {
  const dscrValues = PROPERTIES
    .filter(p => selectedIds.includes(p.id))
    .map(p => computeDSCR({...adjustedRecord(p.id,FINANCIALS[p.id]||{}),hoa:monthlyHOAFor(p,FINANCIALS[p.id]||{}),tax:annualTaxFor(p,FINANCIALS[p.id]||{})}))
    .filter(v => v !== null);

  $("kpiDSCR").title = `${dscrValues.length} properties included`;

  const avgDSCR =
    dscrValues.length === 0
      ? null
      : dscrValues.reduce((a, b) => a + b, 0) / dscrValues.length;

  $("kpiDSCR").textContent = avgDSCR !== null ? avgDSCR.toFixed(2) : "—";
  $("kpiDSCR").className =
    avgDSCR >= DSCR_CONFIG.healthy
      ? "pos"
      : avgDSCR >= DSCR_CONFIG.caution
      ? "warn"
      : "neg";
}

if ($("kpiStress")) {
  const stressScores = PROPERTIES
    .filter(p => selectedIds.includes(p.id))
    .map(p => computePortfolioStress(p, {...adjustedRecord(p.id,FINANCIALS[p.id]||{}),hoa:monthlyHOAFor(p,FINANCIALS[p.id]||{}),tax:annualTaxFor(p,FINANCIALS[p.id]||{})}));

  const avgStress =
    stressScores.length === 0
      ? null
      : stressScores.reduce((a, b) => a + b, 0) / stressScores.length;

  $("kpiStress").textContent =
    avgStress === null
      ? "—"
      : avgStress >= 4
      ? "High"
      : avgStress >= 2
      ? "Moderate"
      : "Low";

  $("kpiStress").className =
    avgStress >= 4 ? "neg" : avgStress >= 2 ? "warn" : "pos";
}

// ✅ CLOSE renderTable()
}
/* ---------------- EDITOR ---------------- */

function openEditor(id) {
  const f = FINANCIALS[id] || {};
  if (!$("modal") || !$("editId")) return;

  $("editId").value = id;
  $("rent").value = f.rent ?? "";
  $("mortgage").value = f.mortgage ?? "";
  $("hoa").value = f.hoa ?? "";
   const hoa = f.hoaInfo || {};
   $("hoaCompany").value = hoa.company ?? "";
   $("hoaWebsite").value = hoa.website ?? "";
   $("hoaPhone").value = hoa.phone ?? "";
   $("hoaEmail").value = hoa.email ?? "";
  $("maintenance").value = f.maintenance ?? "";
  $("tax").value = f.tax ?? "";
  $("rentStart").value = f.rentStartDate ?? "";
  $("rentEnd").value = f.rentEndDate ?? "";
  $("deposit").value = f.deposit ?? "";

  $("modal").style.display = "block";
}

function closeEditor() {
  const m = $("modal");
  if (!m) return;
  if (m.close) m.close(); else m.style.display = "none";
}

async function saveFinancials() {
  if(READ_ONLY||!$("propertySelect")?.value||$("propertySelect").value!==$("editId")?.value)return;
  const requiredIds = [
    "rent","mortgage","hoa","hoaCompany","hoaWebsite","hoaPhone","hoaEmail",
    "maintenance","tax","rentStart","rentEnd","deposit"
  ];

  for (const id of requiredIds) {
    const el = $(id);
    if (!el) {
      console.error(`saveFinancials(): Missing required element #${id}`);
      alert(`Internal error: Missing field "${id}". Please refresh the page.`);
      return;
    }
  }

  const propertyId =
    $("editId")?.value ||
    Array.from($("propertySelect")?.selectedOptions || []).map((o) => o.value)[0];

  if (!propertyId) {
    alert("No property selected. Unable to save.");
    return;
  }

  const existing = FINANCIALS[propertyId] || {};

  const payload = {
    propertyId,
    rent: num($("rent").value),
    mortgage: num($("mortgage").value),
    hoa: num($("hoa").value),
    maintenance: num($("maintenance").value),
    tax: num($("tax").value),
    deposit: num($("deposit").value),
    rentStartDate: $("rentStart").value || null,
    rentEndDate: $("rentEnd").value || null,
hoaInfo: {
  company: $("hoaCompany").value || existing.hoaInfo?.company || null,
  website: $("hoaWebsite").value || existing.hoaInfo?.website || null,
  phone: $("hoaPhone").value || existing.hoaInfo?.phone || null,
  email: $("hoaEmail").value || existing.hoaInfo?.email || null
}

  };

  let res;
  try {
    res = await fetch(FINANCE_SAVE, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    console.error("Network error while saving financials:", err);
    alert("Network error. Please try again.");
    return;
  }

  if (!res.ok) {
    console.error("Save failed:", await res.text());
    alert("Save failed. Please try again.");
    return;
  }

  await loadFinancials();
  if($("saveStatus"))$("saveStatus").textContent="Financials saved for "+(PROPERTIES.find(p=>p.id===propertyId)?.name||propertyId)+".";
  closeEditor();
  renderTable();
  renderHOATable();
}

/* ---------------- INVESTOR MODE ---------------- */

function toggleInvestor() {
  READ_ONLY = !READ_ONLY;
  document.body.classList.toggle("investor", READ_ONLY);
  renderTable();
  renderHOATable();
}

/* ---------------- PDF EXPORT ---------------- */

function exportPDF() {
  window.print();
}


/* ---------------- HOA TABLE ---------------- */
function renderHOATable() {
  const body = $("hoaBody");
  if (!body) return;

  body.innerHTML = "";

  const selectedIds =
    SELECTED.size > 0 ? Array.from(SELECTED) : PROPERTIES.map(p => p.id);

  PROPERTIES
    .filter(p => selectedIds.includes(p.id))
    .forEach(p => {
      const f = FINANCIALS[p.id] || {};

      const hoa = f.hoaInfo || {
        company: f.hoaCompany ?? null,
        website: f.hoaWebsite ?? null,
        phone: f.hoaPhone ?? null,
        email: f.hoaEmail ?? null
      };

      body.innerHTML += `
        <tr>
          <td>${p.name}</td>

          <td>${hoa.company || "—"}</td>

          <td>${
            hoa.website
              ? `<a href="${hoa.website}" target="_blank" rel="noopener">${hoa.website}</a>`
              : "—"
          }</td>

          <td>${formatHOAPhone(hoa.phone)}</td>

          <td>${formatHOAEmail(hoa.email)}</td>
        </tr>
      `;
    });
}
/* ---------------- INIT ---------------- */

const PAGE = document.body?.dataset?.page;

async function initFinance() {
  try {
    await bootstrapFinance();
    await window.loadAdexProperties();
    loadProperties();


    await loadFinancials();
    await loadCountyTaxActuals();
    await loadPlans();
    renderAcquisitions();
    await loadHOAAssessments();
    window.AdexMonitor?.mount(applyLiveMonitorSummary);

    renderPropertySelector();
    bindFinancialsSelect();
     /* ---- Live stress-test updates ---- */
$("reserveInput")?.addEventListener("input", renderTable);


/* ✅ AUTO-SELECT PROPERTY FROM QUERY STRING (Edit link support) */
const params = new URLSearchParams(window.location.search);
const pid = params.get("property");

if (pid && $("propertySelect")) {
  Array.from($("propertySelect").options).forEach((o) => {
    o.selected = o.value === pid;
  });
  onPropertySelect();
}

// Finance dashboard should never look empty
if (PAGE === "finance") {
  const sel = $("propertySelect");
  if (sel && sel.options.length) {
    Array.from(sel.options).forEach((o) => (o.selected = true));
    onPropertySelect();
  }
  renderTable();
}
    // HOA table should always render
    renderHOATable();

  } catch (e) {
    console.error("initFinance failed:", e);
    const msg=document.createElement("p");msg.setAttribute("role","alert");msg.textContent="Finance information could not be loaded. Sign in and refresh before editing.";document.querySelector(".workNav")?.after(msg);document.querySelectorAll("button[onclick*=saveFinancials]").forEach(b=>b.disabled=true);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (PAGE === "finance" || PAGE === "financials") {
    initFinance();
  }
});
