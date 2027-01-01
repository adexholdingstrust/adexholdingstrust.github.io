(()=>{
 const root=document.getElementById('riskBody'),msg=document.getElementById('riskMessage');
 const node=(tag,t)=>{const e=document.createElement(tag);e.textContent=t;return e};
 let state;
 async function api(action,params={}){
  const r=await fetch('/api/admin/investors',{method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params})});
  if(!r.ok)throw Error();
  return r.json();
 }
 function draw(){
  const {tests,tasks,lines}=adexRisk(state.scan,state.reviews);
  root.replaceChildren(node('h3',lines[0]));
  if(Number.isSafeInteger(state.scan?.run)){
   const link=node('a','Open detailed screening log');link.href='https://github.com/adexholdingstrust/adexholdingstrust.github.io/actions/runs/'+state.scan.run;link.rel='noreferrer';root.append(link);
  }
  for(const t of tests){
   root.append(node('p',t.label+' · '+t.state));
   for(const i of t.issues)root.append(node('p','↳ '+i));
  }
  root.append(node('h3','Quarterly reviews'),node('p','Mark a review only after checking its evidence. Each review is due again after 90 days. The status is shared with authorized administrators and the monthly report.'));
  const grid=node('div','');grid.className='riskGrid';root.append(grid);
  tasks.forEach(r=>{
   const card=node('article',''),b=node('button',r.state==='Reviewed'?'Reopen':'Mark reviewed');
   b.type='button';b.setAttribute('aria-label',b.textContent+' · '+r.label);
   card.append(node('strong',r.label),node('p',r.help),node('p',r.state+(r.due?' · Due '+new Date(r.due).toLocaleDateString():'')),b);
   b.onclick=async()=>{
    const status=r.state==='Reviewed'?'open':'reviewed';
    if(!confirm((status==='open'?'Reopen this review?':'Confirm that you reviewed the supporting records?')+' '+r.label))return;
    b.disabled=true;
    try{
     const saved=await api('review',{item:r.id,status});
     if(saved.status!==status)throw Error();
     state.reviews[r.id]=saved;draw();msg.textContent=r.label+' saved. Allow a minute for synchronization.';
     root.querySelectorAll('button')[tasks.indexOf(r)].focus();
    }catch{msg.textContent='Save not confirmed. Check access or storage limits and reload.';b.disabled=false}
   };
   grid.append(card)
  });
 }
 async function load(){
  root.replaceChildren();msg.textContent='Checking the private review record…';
  try{state=await api('compliance');if(!state.reviews)throw Error();draw();msg.textContent='Checks run weekly. These are screening results, not legal certification.'}
  catch{msg.textContent='Review data unavailable. Check your admin session and retry.'}
 }
 document.getElementById('riskReload').onclick=load;load();
})();