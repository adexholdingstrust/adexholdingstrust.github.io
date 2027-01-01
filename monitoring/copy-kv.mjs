const base='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532';
async function cf(path,body){
 const r=await fetch(base+path,{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error'});
 const d=await r.json();
 if(!r.ok||!d.success)throw Error('Cloudflare HTTP '+r.status+' codes '+d.errors.map(x=>x.code));
 return d.result;
}
const name='adex-private-v1',path='/d1/database';
const databases=await cf(path+'?per_page=100');
let db=databases.find(x=>x.name===name);
if(!db){
 if(databases.length>=10)throw Error('No free slots');
 db=await cf(path,{name});
}
const query=(sql,params=[])=>cf(path+'/'+db.uuid+'/query',{sql,params});
await query('CREATE TABLE IF NOT EXISTS migration_state (id TEXT PRIMARY KEY, verified_at INTEGER)');
console.log('D1 schema ready');

await query('CREATE TABLE IF NOT EXISTS adex_records (k TEXT PRIMARY KEY, val TEXT NOT NULL, meta TEXT, expires INTEGER, changed INTEGER NOT NULL)');
await query('CREATE INDEX IF NOT EXISTS adex_expiry ON adex_records(expires) WHERE expires IS NOT NULL');
await query('CREATE TABLE IF NOT EXISTS adex_backup (k TEXT PRIMARY KEY, val TEXT NOT NULL, meta TEXT, expires INTEGER, changed INTEGER NOT NULL)');
if(db.uuid!=='263bf23c-7736-4951-86c4-236f5f8037da')throw Error('Unexpected database');
const bindings=(await cf('/workers/scripts/adex-trust-security/settings')).bindings;
const ns=name=>bindings.find(b=>b.name===name&&b.type==='kv_namespace').namespace_id;
const storage='/storage/kv/namespaces/';
const finance=ns('ACQUISITION_STORE');
if(!(await cf('/storage/kv/namespaces?per_page=100')).some(n=>n.title==='adex-hoa-monitor-dedicated-v1'&&n.id===finance))throw Error('Finance mapping mismatch');
const visitor=ns('ADEX_KV');
const selected=[];
for(const [id,prefix] of [[finance,'monitor:'],[finance,'risk:review:'],[visitor,'journey:history:']]){
 let cursor='';
 do{
  const resp=await fetch(base+storage+id+'/keys?limit=1000&prefix='+encodeURIComponent(prefix)+'&cursor='+encodeURIComponent(cursor),{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},redirect:'error'});
  const data=await resp.json();if(!data.success)throw Error('KV inventory failed');
  for(const row of data.result){
   if(!/^(monitor:(acquisition|loan-baseline|valuations|snapshot|delivery|milestones|payment-state|balance-notice|hoa-progress|health|coverage|bill)(:|$)|risk:review:|journey:history:)/.test(row.name))continue;
   if(row.name.startsWith('journey:')&&!row.expiration)throw Error('History expiry missing');
   selected.push({...row,id});
  }
  cursor=data.result_info?.cursor;
 }while(cursor);
}
if(!selected.some(r=>r.name==='monitor:loan-baseline:v1'))throw Error('Missing finance source');
console.log('Selected records',selected.length);
if(selected.length>1500)throw Error('Review migration volume');
async function read(row){
 const r=await fetch(base+storage+row.id+'/values/'+encodeURIComponent(row.name),{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},redirect:'error'});
 if(!r.ok)throw Error('Source changed or unavailable');
 return r.text();
}
const now=Date.now();
await query('DELETE FROM adex_backup WHERE expires<=?',[Math.floor(now/1000)]);
for(let pos=0;pos<selected.length;pos+=6){
 const group=selected.slice(pos,pos+6);
 const values=await Promise.all(group.map(read));
 const args=group.flatMap((row,i)=>[row.name,values[i],JSON.stringify(row.metadata||null),row.expiration||null,now]);
 await query('INSERT INTO adex_backup(k,val,meta,expires,changed) VALUES '+group.map(()=>'(?,?,?,?,?)').join(',')+' ON CONFLICT(k) DO UPDATE SET val=excluded.val,meta=excluded.meta,expires=excluded.expires,changed=excluded.changed WHERE val<>excluded.val OR meta IS NOT excluded.meta OR expires IS NOT excluded.expires',args);
 const rows=(await query('SELECT k,val,meta,expires FROM adex_backup WHERE k IN ('+group.map(()=>'?').join(',')+')',group.map(r=>r.name)))[0].results;
 for(const [i,r] of group.entries()){
  const v=rows.find(t=>t.k===r.name);
  if(!v||v.val!==values[i]||v.meta!==args[i*5+2]||v.expires!==args[i*5+3])throw Error('Readback mismatch');
 }
 await new Promise(resolve=>setTimeout(resolve,800));
}
await query("INSERT OR REPLACE INTO migration_state VALUES ('kv-copy',?)",[Date.now()]);
console.log('Verified record copies',selected.length);
