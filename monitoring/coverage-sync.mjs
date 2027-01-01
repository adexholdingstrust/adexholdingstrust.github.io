export async function expenseInputs(store,ids,records){
 const hoa={'co-condo':'aurora-oxford-co','co-townhouse':'aurora-hoye-co','ca-sfh-fallbrook':'fallbrook-ca'};
 const inputs={};
 await Promise.all(ids.map(async id=>{
  const f=records?.[id]||{},out=inputs[id]={};
  for(const k of ['rent','hoa','tax','maintenance','managementFee']){
   const n=f[k];
   if(typeof n==='number'&&Number.isFinite(n)&&n>=0)out[k]=n;
   else if(typeof n==='string'&&/^\$?[\d,]+(\.\d+)?$/.test(n.trim()))out[k]=Number(n.replace(/[$,]/g,''));
  }
  if(id.startsWith('lagos-'))return;
  const kind=hoa[id]?'hoa':'tax';
  const r=await store.get('monitor:snapshot:'+kind+':'+(hoa[id]||id),'json');
  if(!r)return;
  if(kind==='hoa'&&Number.isFinite(r.monthlyAssessment))out.hoa=r.monthlyAssessment;
  if(kind==='tax'&&r.assessmentScope!=='base_tax_only'&&Number.isFinite(r.annualAssessment))out.tax=r.annualAssessment;
 }));
 return inputs;
}
export async function syncCoverage(env,now){
 const store=env.ACQUISITION_STORE;
 const loans=await store.get('monitor:loan-baseline:v1','json');
 if(!loans)throw Error('Missing baseline');
 const records={};
 await Promise.all(Object.keys(loans).map(async id=>{
  records[id]=await env.ADEX_KV.get('financials_v1:'+id,'json');
 }));
 const inputs=await expenseInputs(store,Object.keys(loans),records);
 if(!Object.values(inputs).some(f=>f.rent>0))throw Error('Rental records unavailable');
 const key='monitor:coverage:v1',previous=await store.get(key,'json');
 if(!previous||now-previous.at>=86400000||JSON.stringify(previous.inputs)!==JSON.stringify(inputs))
  await store.put(key,JSON.stringify({at:now,inputs}));
}