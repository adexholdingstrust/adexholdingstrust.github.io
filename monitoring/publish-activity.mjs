// One-time release completed. Check the installed revision without redeploying.

const root='https://api.cloudflare.com/client/v4/accounts/8956c5a630c91f81296ffb3e8f9a7532/workers/scripts/adex-trust-security';
async function api(path,body) {
 const headers={Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
 if(body && !(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body)}
 const r=await fetch(root+path,{headers,method:body?'POST':'GET',body,redirect:'error'});
 if(path===''&&r.ok){const part=(await r.formData()).get('worker.js');return typeof part==='string'?part:await part.text()}
 const d=await r.json();
 if(!r.ok||!d.success)throw Error(path+' HTTP '+r.status+' '+d.errors?.map(e=>e.code).join(','));
 return d.result;
}
async function current(){
 const versions=(await api('/deployments')).deployments[0].versions;
 assert.equal(versions.length,1);
 return versions[0].version_id;
}
const previous=await current();
const staged='279efb73-a364-4a67-9de1-36a3e8d06bf3';
if(previous!==staged)throw Error('Active revision differs from the activity release');
