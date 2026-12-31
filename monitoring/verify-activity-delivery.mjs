// Only report aggregate event categories. Keep recipients and searches out of CI logs.
const key=process.env.ADEX_MONITOR_BREVO_API_KEY;
if (!key) throw Error('Missing delivery reporting key');
const res=await fetch('https://api.brevo.com/v3/smtp/statistics/events?days=1&limit=500&sort=desc',{headers:{'api-key':key},redirect:'error'});
if(res.status===401||res.status===403){
 const d=await res.json().catch(()=>({}));
 console.warn('::warning::Delivery reporting unavailable. HTTP '+res.status+(/IP address|IP range/i.test(d.message||'')?' (provider IP restriction)':' (reporting access denied)'));
 process.exit(0);
}
if(!res.ok)throw Error('Delivery check HTTP '+res.status);
const {events}=await res.json();
const categories=['Website visit','Rental search','Land search','Rental viewed','Land viewed','Land map selection'];
const summary={};
for(const e of events){
 if(!categories.some(k=>e.subject?.startsWith(k+' | '))||!e.subject.endsWith(' | Adex'))continue;
 const k=e.subject.split(' | ')[0];
 summary[k]??={};
 summary[k][e.event]=(summary[k][e.event]||0)+1;
}
console.log('Delivery summary',JSON.stringify(summary));
