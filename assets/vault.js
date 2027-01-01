(()=>{
 const $=id=>document.getElementById('va'+id), admin=!!document.getElementById('investorAccess');
 const say=s=>$('Msg').textContent=s;
 const api=async(action,data={})=>{
  const response=await fetch(admin?'/api/admin/investors':'/api/investor',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',redirect:'error',cache:'no-store',body:JSON.stringify({action,...data})});
  if(!response.ok)throw new Error(String(response.status));
  if(action==='download'){
   if(!response.headers.get('content-type')?.startsWith('application/pdf'))throw new Error();
   const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');
   a.href=url;a.download='Adex-document.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),15000);return;
  }
  return response.json()
 };
 const node=(tag,text)=>{let el=document.createElement(tag);el.textContent=text;return el};
 const clear=()=>{$('Items').replaceChildren();if(admin){$('Content').hidden=true;$('Log').replaceChildren();$('Choices').replaceChildren();$('Who').replaceChildren()}else $('Room').hidden=true};
 const run=async fn=>{
  try{await fn()}catch(e){
   if(['401','403','409','503'].includes(e.message)||!/^4/.test(e.message)){clear();if(!admin)$('Login').hidden=false}
   say(({'401':'Code or session invalid. Use a fresh sign-in code.','403':'Administrator access required. Sign in again.','409':'Access has changed. Refresh before editing.','400':'Check the address, expiration date and document format.','413':'Choose a PDF no larger than 5 MB.'})[e.message]||'Unable to complete the request. Refresh and check your sign-in.');
  }
 };
 const bind=(id,fn)=>{$(id)[$(id).tagName==='FORM'?'onsubmit':'onclick']=e=>{e.preventDefault();run(fn)}};
 let state,timer;
 function render(items){
  const box=$('Items');box.replaceChildren();
  if(!items.length)box.append(node('p',admin?'Add the first item to your private library.':'No items are currently shared with you.'));
  for(const item of items){
   const card=node('article','');card.append(node('small',item.details===null?'PDF document':'Financial information'),node('h3',item.title));
   if(item.details!==null)card.append(node('p',item.details));
   else{const btn=node('button','Download PDF');btn.onclick=()=>run(()=>api('download',{id:item.id}));card.append(btn)}
   if(admin){
    const count=state.grants.filter(g=>g.id===item.id).length;
    const btn=node('button','Remove');btn.className='danger';
    btn.onclick=()=>run(async()=>{if(confirm('Permanently remove “'+item.title+'” from the library and all investor accounts?')){await api('withdraw',{id:item.id});await refresh('Item removed.')}});
    card.append(node('p',count+' assigned'),btn);
   }
   box.append(card)
  }
 }
 if(!admin){
  const login=()=>{clear();$('Agreement').checked=false;$('Login').hidden=false;$('Start').hidden=false;$('Verify').hidden=true;$('Code').value='';say('Access is by approval only.')};
  const read=async()=>{
   try{
    const result=await api('list');$('Login').hidden=true;$('Room').hidden=false;
    say('Signed in as '+result.email);render(result.items);
   }catch(e){login();if(e.message!=='401')throw e}
  };
  bind('Start',async()=>{await api('code',{email:$('Email').value});$('Start').hidden=true;$('Verify').hidden=false;say('If this address is approved, check your inbox. Wait one minute before requesting another code.');$('Code').focus()});
  bind('Verify',async()=>{await api('verify',{agreement:$('Agreement').checked?'confidential-2027-01':'',email:$('Email').value,code:$('Code').value});$('Code').value='';await read()});
  bind('Back',login);bind('Logout',async()=>{clear();await api('logout');login()});
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',()=>run(read));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('Room').hidden)run(read)});
  setInterval(()=>{if(!$('Room').hidden)run(read)},60000);
  return
 }
 const selected=()=>state.people.find(p=>p.email===$('Who').value);
 function person(){
  const p=selected(),day=86400000,iso=t=>new Date(t).toISOString().slice(0,10);
  $('Email').value=p?.email||'';$('Email').readOnly=!!p;
  $('Date').min=iso(Date.now());$('Date').max=iso(Date.now()+364*day);
  $('Date').value=iso(p?.expires>Date.now()?p.expires-1:Date.now()+29*day);
  $('Revoke').hidden=!p?.active;$('Save').textContent=p?.active?'Save access':'Approve access';
  const box=$('Choices');box.replaceChildren();
  for(const item of state.items){
   const label=node('label',''),input=node('input','');input.type='checkbox';input.value=item.id;
   input.checked=state.grants.some(g=>g.email===p?.email&&g.id===item.id);
   label.append(input,document.createTextNode((item.details===null?'PDF · ':'Financial · ')+item.title));box.append(label)
  }
  if(!state.items.length)box.textContent='Your private library is empty.'
 }
 async function refresh(message){
  const prior=$('Who').value;
  state=await api('list');$('Content').hidden=false;
  $('Who').replaceChildren(new Option('New investor',''));
  for(const p of state.people)$('Who').add(new Option(p.email+' · '+(!p.active?'Revoked':p.expires>Date.now()?'Approved':'Expired'),p.email));
  if(state.people.some(p=>p.email===prior))$('Who').value=prior;
  person();render(state.items);$('Log').replaceChildren(...state.audit.map(a=>node('p',new Date(a.at).toLocaleString()+' · '+a.actor+' · '+a.action+' · '+a.subject)));
  say(message||'Permissions loaded. New items are private by default.')
 }
 async function save(active){
  const email=$('Email').value.toLowerCase().trim(),ids=[...$('Choices').querySelectorAll(':checked')].map(x=>x.value);
  if(!confirm(active?'Give '+email+' access to '+ids.length+' selected items through '+$('Date').value+' UTC?':'Revoke all access for '+email+'?'))return;
  await api('access',{email,active,ids,expires:Date.parse($('Date').value)+86400000,version:selected()?.version||0});
  await refresh(active?'Access saved for '+email+'.':'Access revoked.');$('Who').value=email;person()
 }
 $('Who').onchange=person;bind('Reload',()=>refresh());bind('Access',()=>save(true));bind('Revoke',()=>save(false));
 $('Type').onchange=()=>{const file=$('Type').value==='file';$('TextLabel').hidden=file;$('Text').required=!file;$('FileLabel').hidden=!file;$('File').required=file};
 bind('Add',async()=>{
  const payload={title:$('Title').value};
  if($('Type').value==='file'){
   const file=$('File').files[0];if(!file||file.size>5242880)throw Error('413');
   payload.pdf=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=bad;r.readAsDataURL(file)});
  }else payload.details=$('Text').value;
  await api('add',payload);$('Add').reset();$('Type').onchange();await refresh('Added privately. Select the investor and save access to share.')
 });
 run(()=>refresh())
})();
