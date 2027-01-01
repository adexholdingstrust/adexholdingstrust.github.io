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


await query('CREATE TABLE IF NOT EXISTS adex_records (k TEXT PRIMARY KEY, val TEXT NOT NULL, meta TEXT, expires INTEGER, changed INTEGER NOT NULL)');
await query('CREATE INDEX IF NOT EXISTS adex_expiry ON adex_records(expires) WHERE expires IS NOT NULL');
await query('CREATE TABLE IF NOT EXISTS adex_backup (k TEXT PRIMARY KEY, val TEXT NOT NULL, meta TEXT, expires INTEGER, changed INTEGER NOT NULL)');
if(db.uuid!=='263bf23c-7736-4951-86c4-236f5f8037da')throw Error('Unexpected database');
const run=async(sql,args=[])=>{const [r]=await query(sql,args);if(!r.success)throw Error('Database operation failed');return r.results};
for(const table of ['adex_records','adex_backup'])await run('DELETE FROM '+table+' WHERE expires<=unixepoch()');
const id='health:'+crypto.randomUUID(),val=crypto.randomUUID();
try{
 await run('INSERT INTO adex_records(k,val,changed,expires) VALUES (?,?,?,unixepoch()+300)',[id,val,Date.now()]);
 if((await run('SELECT val FROM adex_records WHERE k=?',[id]))[0]?.val!==val)throw Error('D1 readback failed');
}finally{await run('DELETE FROM adex_records WHERE k=?',[id])}
await run("INSERT INTO adex_backup SELECT * FROM adex_records WHERE k NOT LIKE 'journey:open:%' AND k NOT LIKE 'health:%' ON CONFLICT(k) DO UPDATE SET val=excluded.val,meta=excluded.meta,expires=excluded.expires,changed=excluded.changed WHERE adex_backup.changed<>excluded.changed OR adex_backup.val<>excluded.val");
const [{n}]=await run("SELECT count(*) n FROM adex_records a LEFT JOIN adex_backup b USING(k) WHERE a.k NOT LIKE 'journey:open:%' AND a.k NOT LIKE 'health:%' AND (a.val IS NOT b.val OR a.expires IS NOT b.expires OR a.meta IS NOT b.meta)");
if(n)throw Error('Backup differs, retry after concurrent updates');
await run("INSERT OR REPLACE INTO migration_state VALUES ('verified',?)",[Date.now()]);
console.log('Storage readback and mirror verified');
const settings=await cf('/workers/scripts/adex-trust-security/settings');
const namespace=settings.bindings.find(b=>b.name==='ADEX_KV'&&b.type==='kv_namespace').namespace_id;
const storage='/storage/kv/namespaces/'+namespace;
const keys=await cf(storage+'/keys?prefix=financials_v1%3A&limit=1000');
if(!keys.length||keys.length>=1000)throw Error('Review finance source size');
for(const row of keys){
 const key=row.name;
 if(!key.startsWith('financials_v1:')||row.expiration)throw Error('Unexpected source');
 const raw=await fetch(base+storage+'/values/'+encodeURIComponent(key),{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},redirect:'error'});
 if(!raw.ok)throw Error('Financial source unavailable');
 const val=await raw.text();
 await run("INSERT OR IGNORE INTO adex_records (k,val,changed) VALUES(?,?,?)",[key,val,Date.now()]);
 if((await run('SELECT val FROM adex_records WHERE k=?',[key]))[0].val!==val)throw Error('Review simultaneous finance edit');
}
console.log('Verified financial records',keys.length);
const resp=await fetch(base+'/workers/scripts/adex-trust-security',{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN}});
const entry=(await resp.formData()).get('worker.js'),src=typeof entry==='string'?entry:await entry.text();

const patterns=src.split('\n').filter(l=>/\b(readKVJSON|writeKVJSON|writeEvent|writeFinanceKV)\(/.test(l)).map(l=>l.trim().replace(/['"`]([^'"`]+)['"`]/g,(_,v)=>/^[a-zA-Z0-9:_-]{1,30}$/.test(v)?v:'[text]').replace(/[A-Za-z0-9_-]{22,}/g,'-').slice(0,85));
console.log('Key names',patterns.join(' '));
console.log('Policy',src.slice(src.indexOf('async function rateLimit'),src.indexOf('async function rateLimit')+450).replace(/\s+/g,' ').slice(0,380));
