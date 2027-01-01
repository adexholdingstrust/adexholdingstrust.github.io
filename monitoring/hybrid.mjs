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
const [state]=await query("SELECT verified_at FROM migration_state WHERE id='kv-copy'");
if(!state.results.length||Date.now()-state.results[0].verified_at>3600000)throw Error('Fresh verified copy required');
await query("INSERT OR IGNORE INTO adex_records SELECT * FROM adex_backup WHERE k LIKE 'journey:history:%' AND expires>unixepoch()");
const [mismatch]=await query("SELECT count(*) n FROM adex_backup b LEFT JOIN adex_records r USING(k) WHERE b.k LIKE 'journey:history:%' AND b.expires>unixepoch() AND (r.val IS NOT b.val OR r.meta IS NOT b.meta OR r.expires IS NOT b.expires)");
if(mismatch.results[0].n)throw Error('History mismatch');
console.log('History ready');
const resp=await fetch(base+'/workers/scripts/adex-trust-security',{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN}});
const entry=(await resp.formData()).get('worker.js'),src=typeof entry==='string'?entry:await entry.text();
console.log('Entrypoints',src.match(/async fetch\([^)]{0,55}\)\s*\{/g),src.match(/export default \{/g)?.length);
console.log('Stores', [...new Set([...src.matchAll(/(?:ADEX_KV|ACQUISITION_STORE)\.(\w+)\(/g)].map(x=>x[1]))]);
console.log('Finance primitives',src.split('\n').filter(x=>x.includes('financials_v1:')).map(x=>x.match(/\.(get|put|delete|list)\(/)?.[1]||'key'));
