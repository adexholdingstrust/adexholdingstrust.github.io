(function visitorPanel(){
 const root=document.getElementById('visits');
 const el=id=>root.querySelector('#'+id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=ms=>ms?`${Math.floor(ms/60000)}m ${Math.floor(ms/1000)%60}s`:'—';
 const date=t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles',timeZoneName:'short'});
 const live=x=>!x.closed&&Date.now()-x.last<90000;
 const listing=e=>/viewed$/.test(e.kind);
 let state,chosen='',busy=false;
 function summary(title,values){
   const counts=new Map();
   for(const v of values)counts.set(v,(counts.get(v)||0)+1);
   const top=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5);
   return `<section><h3>${title}</h3>${top.map(([k,n])=>`<div class="jr-line"><span>${esc(k)}</span><b>${n}</b></div><meter min="0" max="${top[0][1]}" value="${n}"></meter>`).join('')||'No activity yet'}</section>`;
 }
 function draw(){
   if(!state)return;
   const all=state.visits, visits=all.filter(x=>Date.now()-x.last<Number(el('jrDays').value)*86400000);
   const ids=[...new Set(visits.map(x=>x.visitor))], history=id=>all.filter(x=>x.visitor===id);
   const returning=ids.filter(id=>history(id).length>1).length;
   const events=visits.flatMap(x=>x.events), viewed=events.filter(listing), timed=viewed.filter(e=>e.ms);
   const stats=[['Active now',ids.filter(id=>history(id).some(live)).length],['Visitors',ids.length],['Returning',ids.length?Math.round(100*returning/ids.length)+'%':'—'],['Listing views',viewed.length],['Avg. active per view',fmt(Math.round(timed.reduce((n,e)=>n+e.ms,0)/(timed.length||1)))]];
   el('jrStats').innerHTML=stats.map(([k,v])=>`<section>${k}<strong>${v}</strong></section>`).join('');
   el('jrRanks').innerHTML=summary('Most viewed',viewed.map(e=>e.label))+summary('Visit sources',visits.map(x=>x.source))+summary('Popular filters',events.filter(e=>e.kind.endsWith('search')&&e.label!=='Filters cleared').map(e=>e.kind.replace(' search','')+' · '+e.label));
   const interest=[['Investor page views','Investor relations'],['Portfolio views','Portfolio'],['PDF requests','Portfolio summary'],['Email clicks','Email link selected'],['Phone clicks','Phone link selected']];
   el('jrInterest').innerHTML=interest.map(([k,label])=>`<section>${k}<strong>${events.filter(e=>e.label===label).length}</strong></section>`).join('');
   const q=el('jrFind').value.trim().toLowerCase();
   const users=ids.filter(id=>id.toLowerCase().includes(q)||history(id).some(x=>[x.place,x.source,...x.events.map(e=>e.kind+" "+e.label)].join(' ').toLowerCase().includes(q)));
   if(!users.includes(chosen))chosen=users[0]||'';
   el('jrPeople').innerHTML=users.map(id=>{
     const h=history(id),x=h[0], labels=h.flatMap(x=>x.events.filter(listing).map(e=>e.label)), repeat=new Set(labels).size<labels.length;
     return `<button type="button" data-visitor="${esc(id)}" aria-pressed="${chosen===id}">${esc(id)} ${h.some(live)?' · Active':''}<small>${esc(x.place||'Location unavailable')} · ${h.length} visit${h.length===1?'':'s'}${repeat?' · Repeat views':''}</small></button>`;
   }).join('')||'No matching visitors';
   const h=history(chosen);
   el('jrHistory').innerHTML=h.map(x=>`<article><b>${date(x.start)} · ${fmt(x.total)} active</b><p>${esc(x.device)} · ${esc(x.source)} · ${x.closed?'Summary sent':live(x)?'Active':'Awaiting summary'}</p>${x.events.map(e=>`<div class="jr-line"><span><small>${esc(e.kind)}</small>${esc(e.label)}</span><b>${fmt(e.ms)}</b></div>`).join('')}</article>`).join('')||'Select a visitor for their history.';
   el('jrStatus').textContent=(state.truncated?'Latest 300 completed visits plus active visits. ':'')+(state.health?'Summary service last checked '+date(state.health.checked):'Waiting for the first summary service check.');
 }
 async function refresh(){
   if(busy||document.hidden)return;busy=true;
   try{
     const r=await fetch('/api/admin/events?report=visits',{credentials:'same-origin',cache:'no-store',redirect:'error'});
     if(!r.ok)throw Error();
     const d=await r.json();if(!Array.isArray(d.visits))throw Error();
     state=d;draw();
   }catch{state=null;for(const k of ['jrStats','jrRanks','jrPeople','jrHistory'])el(k).replaceChildren();el('jrStatus').textContent='Visitor history unavailable. Check your admin sign-in and refresh.'}
   finally{busy=false}
 }
 el('jrPeople').onclick=e=>{const btn=e.target.closest('[data-visitor]');if(btn){chosen=btn.dataset.visitor;draw()}};
 el('jrDays').onchange=draw;el('jrFind').oninput=draw;el('jrRefresh').onclick=refresh;
 refresh();setInterval(refresh,60000);
})();
