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
 return paid&&monitorMonth(month)>paid.slice(0,7)?{...record,mortgage:0}:record;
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
function renderAcquisitions(){
 const root=document.getElementById('acquisitionPlans');
 if(!root)return;
 root.replaceChildren();
 for(const id of acquisitionIds){
  const plan=plans[id],panel=document.createElement('article');
  root.appendChild(panel);
  panel.style.cssText='border:1px solid #8093a555;border-radius:14px;padding:20px;border-top:3px solid #bc9656';
  const add=(tag,text,style='')=>{const el=document.createElement(tag);el.textContent=text;el.style.cssText=style;panel.appendChild(el);return el;};
  const title='Lancaster '+(acquisitionIds.indexOf(id)+1)+' · Parcel '+id.slice(-3);
  add('strong',title,'font-size:18px');
  if(!plan){add('p','Status unavailable. Reload after signing in. Seller-paid estimates are shown until verified.');continue;}
  const target=new Date(plan.target+'-01T12:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
  const monthly=Number(FINANCIALS[id]?.mortgage);
  add('p',plan.paidOn?'Paid off · '+plan.paidOn:'Estimated payoff · '+target+(monthly>0?' · '+usd(monthly)+'/mo':''),'margin:8px 0');
  add('p',plan.taxOn?'You pay property taxes from '+plan.taxOn:'Seller pays property taxes','font-weight:600;margin:6px 0 14px');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
  const fields=[['paidOn','Paid off'],['deedOn','Deed recorded'],['taxOn','I pay property taxes']];
  const controls={};
  for(const [name,label] of fields){
   const row=add('div','','display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:12px 0;border-top:1px solid #8093a544');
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
  save.type='button';save.disabled=true;
  const dirty=()=>{save.disabled=false;msg.textContent='Changes have not been saved.'};
  save.onclick=async()=>{
   const data={id,revision:plan.revision},changes=[];
   for(const [k,{cb,date,label}] of Object.entries(controls)){
    if(cb.checked&&(!date.value||!date.checkValidity())){msg.textContent='Enter a valid date through today for '+label+'.';return}
    data[k]=cb.checked?date.value:null;
    if(data[k]!==plan[k])changes.push(label+' — '+(data[k]||'clear confirmation'));
   }
   if(!changes.length){msg.textContent='No changes.';return}
   if(data.taxOn&&(!data.paidOn||data.taxOn<data.paidOn)){msg.textContent='Confirm payoff on or before the tax transfer date.';return}
   if(!confirm(title+'\n\n'+changes.join('\n')+'\n\nSave these changes to the dashboard and reminders?'))return;
   save.disabled=true;msg.textContent='Saving…';
   try{
    const r=await fetch(milestoneUrl,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Adex-Action':'acquisition'},body:JSON.stringify(data)});
    if(!r.ok)throw Error(r.status===409?'Reload to see a newer version.':'Save could not be confirmed. Reload and check the status.');
    const saved=await r.json();
    if(!saved.revision)throw Error('Reload to verify the change.');
    plans[id]=saved;
    const other=root.children[1-acquisitionIds.indexOf(id)];
    renderAcquisitions();
    root.children[1-acquisitionIds.indexOf(id)].replaceWith(other);
    root.children[acquisitionIds.indexOf(id)].querySelector('[role=status]').textContent='Saved. Monitoring may take a minute to update.';
    renderTable();renderHOATable();
   }catch(e){msg.textContent=e.message;save.disabled=false;}
  };
 }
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
function annualTaxFor(property, record,month) {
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
      <div class="modalItem"><div class="modalLabel">Mortgage</div><div class="modalValue">${usd(mortgage)}</div></div>
      <div class="modalItem"><div class="modalLabel">HOA</div><div class="modalValue">${usd(hoa)}</div></div>
      <div class="modalItem"><div class="modalLabel">Maintenance</div><div class="modalValue">${usd(maintenance)}</div></div>
      <div class="modalItem"><div class="modalLabel">Taxes</div><div class="modalValue">${usd(tax)}</div></div>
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
  <td>${usd(mortgageVal)}</td>
  <td>${usd(hoaVal)}</td>
  <td>${usd(maintVal)}</td>
  <td>${sellerPays(p.id,month)?"Seller pays":usd(taxVal)}</td>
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
