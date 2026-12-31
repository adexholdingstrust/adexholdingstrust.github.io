export async function acquisitionRequest(req,store){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 const ids=['lancaster-ca-210','lancaster-ca-253'];
 const key=id=>'monitor:milestones:'+id;
 try{
  const base=await store.get('monitor:acquisition:v1','json');
  if(!ids.every(id=>base?.[id]?.payer==='seller'))return reply({error:'Configuration unavailable'},503);
  const read=async id=>({...base[id],paidOn:null,deedOn:null,taxOn:null,revision:'initial',...await store.get(key(id),'json')});
  if(req.method==='GET')return reply(Object.fromEntries(await Promise.all(ids.map(async id=>[id,await read(id)]))));
  if(req.method!=='POST'||req.headers.get('Origin')!=='https://adexholdings.com'||req.headers.get('Content-Type')!=='application/json'||req.headers.get('X-Adex-Action')!=='acquisition')return reply({error:'Invalid request'},403);
  const raw=await req.text();
  if(raw.length>1024)return reply({},413);
  let input;try{input=JSON.parse(raw)}catch{return reply({},400)}
  if(!ids.includes(input?.id))return reply({},400);
  const {id,revision,paidOn,deedOn,taxOn}=input;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date());
  const valid=d=>d===null||(typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&d<=today&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d);
  if(![paidOn,deedOn,taxOn].every(valid)||taxOn&&(!paidOn||taxOn<paidOn))return reply({error:'Check dates and confirm payoff before transferring taxes.'},422);
  const current=await read(id);
  if(current.revision!==revision)return reply({error:'Record changed. Reload before saving.'},409);
  const data={paidOn,deedOn,taxOn,payer:taxOn?'owner':'seller',revision:crypto.randomUUID(),updatedAt:new Date().toISOString()};
  await store.put(key(id),JSON.stringify(data));
  return reply({...current,...data});
 }catch{return reply({error:'Acquisition storage unavailable'},503)}
}