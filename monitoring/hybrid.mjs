const base='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532';
async function cf(path,body){
 const r=await fetch(base+path,{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error'});
 const d=await r.json();
 if(!r.ok||!d.success)throw Error('Cloudflare HTTP '+r.status+' codes '+d.errors.map(x=>x.code));
 return d.result;
}
const name='adex-private-v1',path='/d1/database';
let databases;
try{databases=await cf(path+'?per_page=100')}catch(e){
 if(!process.env.ADEX_FALLBACK||process.env.ADEX_FALLBACK===process.env.CLOUDFLARE_API_TOKEN||!/401|403/.test(e.message))throw e;
 process.env.CLOUDFLARE_API_TOKEN=process.env.ADEX_FALLBACK;
 databases=await cf(path+'?per_page=100');
}
let db=databases.find(x=>x.name===name);
if(!db){
 if(databases.length>=10)throw Error('No free slots');
 db=await cf(path,{name});
}
const query=(sql,params=[])=>cf(path+'/'+db.uuid+'/query',{sql,params});
await query('CREATE TABLE IF NOT EXISTS migration_state (id TEXT PRIMARY KEY, verified_at INTEGER)');
console.log('D1 schema ready');
