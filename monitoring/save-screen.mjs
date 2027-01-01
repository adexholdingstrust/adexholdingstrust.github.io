import {readFileSync} from 'node:fs';
const report=JSON.parse(readFileSync('risk-result.json','utf8'));
if(!Number.isFinite(report.at)||!['links','policy','access','claims','consent'].every(k=>Array.isArray(report.checks[k])))throw Error('Incomplete scan');
const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
const base='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/storage/kv/namespaces';
const ns=(await (await fetch(base+'?per_page=100',{headers})).json()).result.find(n=>n.title==='adex-hoa-monitor-dedicated-v1');
const path=base+'/'+ns.id+'/values/risk%3Ascan%3Av1';
const r=await fetch(path+'?expiration_ttl=3024000',{method:'PUT',body:JSON.stringify(report),headers,redirect:'error'});
if(!r.ok){const info=await r.json().catch(()=>({}));throw Error('Scan storage '+r.status+' '+info.errors?.map(e=>e.code+' '+e.message.slice(0,110)).join(' '))}
for(let i=0;i<6;i++){
 const v=await fetch(path,{headers});
 if(v.ok&&(await v.json()).at===report.at){console.log('Verified private screening record');process.exit(0)}
 await new Promise(r=>setTimeout(r,11000));
}
throw Error('Unable to verify screening record');
