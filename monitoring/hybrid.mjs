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
if(!db)throw Error('Expected D1 database missing');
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
await run("DELETE FROM adex_backup WHERE k LIKE 'rl:%' OR k LIKE 'journey:open:%'");
await run("INSERT INTO adex_backup SELECT * FROM adex_records WHERE k NOT LIKE 'journey:open:%' AND k NOT LIKE 'health:%' AND k NOT LIKE 'rl:%' ON CONFLICT(k) DO UPDATE SET val=excluded.val,meta=excluded.meta,expires=excluded.expires,changed=excluded.changed WHERE adex_backup.changed<>excluded.changed OR adex_backup.val<>excluded.val");
const [{n}]=await run("SELECT count(*) n FROM adex_records a LEFT JOIN adex_backup b USING(k) WHERE a.k NOT LIKE 'journey:open:%' AND a.k NOT LIKE 'health:%' AND a.k NOT LIKE 'rl:%' AND (a.val IS NOT b.val OR a.expires IS NOT b.expires OR a.meta IS NOT b.meta)");
if(n)throw Error('Backup differs, retry after concurrent updates');
await run("INSERT OR REPLACE INTO migration_state VALUES ('verified',?)",[Date.now()]);
console.log('Storage readback and mirror verified');
const day=new Date().toISOString().slice(0,10);
async function stats(fragment){
 const r=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},body:JSON.stringify({query:'{viewer{accounts(filter:{accountTag:"8956c5a630c91f81296ffb3e8f9a7532"}){data:'+fragment+'}}}'})});
 const v=await r.json(),rows=v.data?.viewer?.accounts?.[0]?.data;
 if(!rows)throw Error('Usage metrics unavailable '+v.errors?.[0]?.message?.replace(/[a-f0-9]{20,}/g,'-')?.slice(0,125));
 return rows;
}
const kv=await stats('kvOperationsAdaptiveGroups(limit:50,filter:{date:"'+day+'"}){dimensions{actionType} sum{requests}}');
const d1=await stats('d1AnalyticsAdaptiveGroups(limit:10,filter:{date:"'+day+'"}){sum{rowsRead rowsWritten}}');
const used=Object.fromEntries(kv.map(x=>[x.dimensions.actionType,x.sum.requests]));
if(!d1.length)throw Error('D1 statistics unavailable');
const report={at:Date.now(),day,kvWrites:used.write??0,kvLists:used.list??0,kvReads:used.read??0,kvDeletes:used.delete??0,d1Writes:d1[0].sum.rowsWritten,d1Reads:d1[0].sum.rowsRead};
await run("INSERT OR REPLACE INTO adex_records(k,val,changed) VALUES('system:quota',?,?)",[JSON.stringify(report),report.at]);
console.log('Private usage snapshot updated');

import {adexHealth} from './health-data.mjs';
import {hybridEnv} from './hybrid-store.mjs';
const dbClient={prepare(sql){
 const make=params=>({first:async()=> (await run(sql,params))[0],all:async()=>({results:await run(sql,params)}),run:async()=>{await run(sql,params);return {success:true}}});
 return {...make([]),bind:(...params)=>make(params)};
}};
const privateHealth=await adexHealth(dbClient);
if(!privateHealth?.backup||!privateHealth?.quota)throw Error('Health panel data unavailable');
const key='monitor:milestones:probe-'+crypto.randomUUID();
const open=()=>hybridEnv({ADEX_DATA:dbClient,ACQUISITION_STORE:{},HOA_MONITOR_KV:{}});
try{
 await open().ACQUISITION_STORE.put(key,JSON.stringify({probe:val}),{expirationTtl:300});
 if((await open().HOA_MONITOR_KV.get(key,'json'))?.probe!==val)throw Error('Save verification failed');
}finally{await run('DELETE FROM adex_records WHERE k=?',[key])}
const [{n:finance}]=await run("SELECT count(*) n FROM adex_records WHERE k LIKE 'financials_v1:%'");
const [{n:fresh}]=await run("SELECT count(*) n FROM adex_records WHERE k LIKE 'monitor:snapshot:%' AND changed>?",[Date.now()-86400000]);
console.log('Verified dashboard persistence, private health data, finance count and recent snapshots',finance,fresh);
