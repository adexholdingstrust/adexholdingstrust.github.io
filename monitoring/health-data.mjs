export async function adexHealth(db){
 if(!db)return null;
 const {results}=await db.prepare("SELECT k,val,changed FROM adex_records WHERE k IN ('system:quota','monitor:health','journey:health') OR (k>='monitor:delivery:' AND k<'monitor:delivery;') OR (k>='monitor:milestones:' AND k<'monitor:milestones;') OR (k>='financials_v1:' AND k<'financials_v1;')").all();
 const read=k=>JSON.parse(results.find(x=>x.k===k)?.val||'null');
 const latest=prefix=>Math.max(0,...results.filter(x=>x.k.startsWith(prefix)).map(x=>x.changed));
 const mail=results.filter(x=>x.k.startsWith('monitor:delivery:')).map(x=>JSON.parse(x.val));
 const mirror=await db.prepare("SELECT verified_at FROM migration_state WHERE id='verified'").first();
 return {quota:read('system:quota'),backup:mirror?.verified_at,journey:read('journey:health'),monitor:read('monitor:health'),finance:Math.max(latest('financials_v1:'),latest('monitor:milestones:')),email:Math.max(0,...mail.filter(x=>x.status==='sent').map(x=>Date.parse(x.updatedAt)||0)),failed:mail.filter(x=>x.status==='failed'&&Date.now()-Date.parse(x.updatedAt)<86400000).length};
}