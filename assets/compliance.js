// Same status rules for the private dashboard and both monthly report formats.
globalThis.adexRisk=function(scan,reviews={},now=Date.now()){
 const day=86400000;
 const topics={
 notices:['Policies and disclosures','Review terms, liability limits, refund wording and notice dates with counsel.'],
 housing:['Fair housing','Verify rental criteria, accommodations and local fee disclosures.'],
 rights:['Image and video rights','Check licenses, photographer permissions and any releases against the gallery.'],
 claims:['Listing accuracy','Confirm rent, availability, parcel details and recorded ownership against source records.'],
 privacy:['Privacy and retention','Review open requests, provider retention, deletion exceptions and international transfers.'],
 investors:['Investor access','Review confidentiality terms, approved users, expirations, documents and securities restrictions.'],
 access:['Accessibility','Check keyboard navigation, screen readers, contrast, PDF alternatives and assistance requests.']
 };
 const checks={consent:'Analytics consent and withdrawal',links:'Legal links and contact details',access:'Image descriptions, contrast and controls',claims:'Listing and marketing flags',policy:'Notices and investor agreement'};
 const fresh=!!scan&&scan.at<=now+300000&&now-scan.at<9*day;
 const tests=Object.entries(checks).map(([id,label])=>{
  const data=scan?.checks?.[id],valid=Array.isArray(data);
  return {label,issues:valid?data:[],state:!fresh||!valid?'Unverified':data.length?'Review':'Passed'};
 });
 const tasks=Object.entries(topics).map(([id,[label,help]])=>{
  const r=reviews[id],done=r?.status==='reviewed'&&Number.isFinite(r.at)&&r.at<=now+300000;
  const due=done?r.at+90*day:null;
  return {id,label,help,due,state:!done?'Pending':due<=now?'Overdue':due-now<=14*day?'Due soon':'Reviewed'};
 });
 const pending=tasks.filter(x=>x.state!=='Reviewed'),failed=tests.filter(x=>x.state!=='Passed');
 const lines=[fresh?'Automated checks · '+(tests.length-failed.length)+' of '+tests.length+' passed on '+new Date(scan.at).toISOString().slice(0,10):'Automated checks unavailable or at least nine days old. Review the dashboard.',
 ...failed.map(t=>t.label+' · '+t.state+(t.issues.length?' ('+t.issues.length+' flags)':'')),
 'Quarterly review · '+pending.length+' of '+tasks.length+' need attention',
 ...pending.map(t=>t.label+' · '+t.state+(t.due?' by '+new Date(t.due).toISOString().slice(0,10):''))];
 return {fresh,tests,tasks,lines};
};
