(()=>{
 const by=id=>document.getElementById(id), toggle=by('openMenu');
 by('year').textContent=new Date().getFullYear();
 toggle.onclick=()=>toggle.setAttribute('aria-expanded', String(by('menu').classList.toggle('expanded')));
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&by('menu').classList.contains('expanded')){toggle.click();toggle.focus()}});
 document.addEventListener('click',e=>{
   const link=e.target.closest('a[data-interest]');
   if(link&&typeof trackEvent==='function')trackEvent('page_view',{interest:link.dataset.interest,map:true});
 });
 const mast=document.querySelector('.mast');
 if(mast){
   const target=document.querySelector('main')||document.querySelector('.container > :is(.card,.vista,.intro,.sectionHead,.prose)')||mast.nextElementSibling;
   if(target){const skip=document.createElement('a');skip.href='#'+(target.id||'pageContent');target.id=skip.hash.slice(1);target.tabIndex=-1;skip.className='skipContent';skip.textContent='Skip to content';mast.before(skip)}
 }
 if(!window.ADEX_DATA)return;
 const {rentals,lands}=window.ADEX_DATA;
 const stats={homes:rentals.length,lots:lands.length,acres:lands.reduce((n,x)=>n+x.acres,0).toFixed(2),countries:new Set([...rentals,...lands].map(x=>x.country)).size};
 document.querySelectorAll('[data-stat]').forEach(el=>el.textContent=stats[el.dataset.stat]);
 const select=by('region');if(!select)return;
 const regions={California:['Los Angeles County'],Colorado:[],Nevada:['Nye County','Elko County'],Arizona:['Apache County','Navajo County'],Utah:['Iron County'],'New Mexico':['Valencia County'],Nigeria:[]};
 const code={California:'CA',Colorado:'CO'};
 for(const market of Object.keys(regions))select.add(new Option(market,market));
 select.onchange=()=>{
   const region=select.value, box=by('holdings');box.replaceChildren();
   by('regionMap').href='https://www.google.com/maps?q='+encodeURIComponent(region==='Nigeria'?'Lagos, Nigeria':region+', USA');
   function add(x,land){
     const a=document.createElement('a');a.href=(land?'land':'property')+'.html?id='+encodeURIComponent(x.id);
     a.textContent=(land?x.county+' · '+x.acres+' acres · '+x.parcelId:x.name)+' ↗';box.append(a)
   }
   rentals.filter(x=>region==='Nigeria'?x.country===region:code[region]&&x.state===code[region]).forEach(x=>add(x,false));
   lands.filter(x=>regions[region].includes(x.county)).forEach(x=>add(x,true))
 };select.onchange()
})();
