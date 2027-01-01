export function hybridEnv(env){
 const db=env.ADEX_DATA;
 if(!db)return env;
 function wrap(kv,visits){
  if(!kv)return kv;
  const routed=k=>visits?/^(journey:(open:|history:|health$)|financials_v1:|eventlog_v1$|admin_audit_v1$|alert_thresholds_v1$|lease_alert_sent_v1:|rl:)/.test(k):/^(monitor:(snapshot:|milestones:|delivery:|health$|coverage:|payment-state|balance-notice:|hoa-progress:|bill:)|risk:review:)/.test(k);
  const now=()=>Math.floor(Date.now()/1000);
  return new Proxy(kv,{get(target,prop){
   if(prop==='get')return async(k,opt)=>{
    if(!routed(k))return kv.get(k,opt);
    const row=await db.prepare('SELECT val,expires FROM adex_records WHERE k=?').bind(k).first();
    if(!row){
     if(k.startsWith('journey:history:')||k.startsWith('rl:')&&Date.now()>Date.parse('2027-01-02T01:00:00Z'))return null;
     return kv.get(k,opt);
    }
    if(row.expires!==null&&row.expires<=now())return null;
    const type=typeof opt==='string'?opt:opt?.type;
    if(type&&type!=='text'&&type!=='json')throw Error('Unexpected data format');
    return type==='json'?JSON.parse(row.val):row.val;
   };
   if(prop==='put')return async(k,val,opt={})=>{
    if(!routed(k))return kv.put(k,val,opt);
    if(typeof val!=='string')throw Error('Unexpected record type');
    const exp=k.startsWith('rl:')?now()+86400:opt.expiration??(opt.expirationTtl?now()+opt.expirationTtl:null);
    const result=await db.prepare('INSERT INTO adex_records(k,val,meta,expires,changed) VALUES(?,?,?,?,?) ON CONFLICT(k) DO UPDATE SET val=excluded.val,meta=excluded.meta,expires=excluded.expires,changed=excluded.changed').bind(k,val,JSON.stringify(opt.metadata??null),exp,Date.now()).run();
    if(!result.success)throw Error('Storage failed');
   };
   if(prop==='delete')return async k=>{
    if(!routed(k))return kv.delete(k);
    if(k.startsWith('journey:open:')){
     if(legacy.has(k))await kv.delete(k);
     return db.prepare('DELETE FROM adex_records WHERE k=?').bind(k).run();
    }
    throw Error('Unsupported removal');
   };
   if(prop==='list'&&visits)return async opts=>{
    const prefix=opts?.prefix;
    if(prefix==='financials_v1:'){
     const rows=await db.prepare("SELECT k AS name FROM adex_records WHERE k>='financials_v1:' AND k<'financials_v1;' ORDER BY k").all();
     return {keys:rows.results,list_complete:true};
    }
    if(!prefix?.startsWith('journey:open:')&&!prefix?.startsWith('journey:history:'))return kv.list(opts);
    const result=await db.prepare("SELECT k,meta FROM adex_records WHERE k>=? AND k<? AND (expires IS NULL OR expires>?) ORDER BY k").bind(prefix,prefix+'~',now()).all();
    const keys=result.results.map(r=>({name:r.k,metadata:JSON.parse(r.meta)}));
    if(prefix==='journey:open:'&&Date.now()<Date.parse('2027-01-04T12:00:00Z')){
     let cursor;
     do{
      const p=await kv.list({prefix,cursor});
      for(const e of p.keys){legacy.add(e.name);keys.push(e)}
      cursor=p.list_complete?null:p.cursor;
     }while(cursor);
    }
    return {keys,list_complete:true};
   };
   const v=target[prop];return typeof v==='function'?v.bind(target):v;
  }});
 }
 const legacy=new Set();
 return {...env,ADEX_KV:wrap(env.ADEX_KV,true),ACQUISITION_STORE:wrap(env.ACQUISITION_STORE,false),HOA_MONITOR_KV:wrap(env.HOA_MONITOR_KV,false)};
}