import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {investorPortal} from './handler.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('vault.mjs',import.meta.url),'utf8');
const {execute}=await import('data:text/javascript;base64,'+Buffer.from(source.replace("import { DurableObject } from 'cloudflare:workers';","class DurableObject {}")).toString('base64'));
test('Two approved accounts, separate reports, signed admin identity and instant revocation',async()=>{
 const d=new DatabaseSync(':memory:');d.exec(source.split('this.store.sql.exec(`')[1].split('`')[0]);
 const sql={exec:(s,...a)=>d.prepare(s).all(...a)};
 const actor='admin@example.invalid',email='first@example.invalid',second='other@example.invalid';
 const issuer='https://adexholdings.cloudflareaccess.com';
 const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const pub=await crypto.subtle.exportKey('jwk',keys.publicKey);
 const part=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const payload=part({alg:'RS256',kid:'test'})+'.'+part({email:actor,exp:Date.now()/1000+60,iss:issuer,aud:['bfb83455ec39b284168bab43e8799f32b5123c50925bb0f69456e3c2a56033a4']});
 const jwt=payload+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(payload))).toString('base64url');
 const mail=new Map();
 globalThis.requireAccessIdentity=()=>({ok:true,email:actor});
 globalThis.fetch=async(u,o)=>{
  if(u===issuer+'/cdn-cgi/access/certs')return Response.json({keys:[{...pub,kid:'test'}]});
  const m=JSON.parse(o.body);mail.set(m.to[0].email,m.textContent.match(/[0-9]{8}/)[0]);return Response.json({ok:true})
 };
 const env={BREVO_API_KEY:'local-mock',INVESTOR_STORE:{idFromName:x=>x,get:()=>({fetch:async(_,r)=>Response.json(execute(sql,JSON.parse(r.body)))})}};
 const ctx={waitUntil:()=>{}};
 const call=(b,admin=false,cookie='',auth=jwt,origin='https://adexholdings.com')=>investorPortal(new Request('https://adexholdings.com/api/'+(admin?'admin/investors':'investor'),{method:'POST',body:JSON.stringify(b),headers:{origin,cookie,'cf-access-jwt-assertion':auth,'content-type':'application/json'}}),env,ctx,admin);
 assert.equal((await call({action:'list'},true,'','')).status,403);
 assert.equal((await call({action:'list'},true,'',jwt,'https://invalid.example')).status,403);
 const risk=new Map();
 env.ACQUISITION_STORE={get:async k=>risk.get(k)||null,put:async(k,v)=>risk.set(k,JSON.parse(v))};
 assert.equal((await call({action:'compliance'},true,'','')).status,403);
 assert.equal((await call({action:'review',item:'rights',status:'reviewed'},true)).status,200);
 assert.equal((await (await call({action:'compliance'},true)).json()).reviews.rights.status,'reviewed');
 assert.equal((await call({action:'review',item:'other',status:'open'},true)).status,400);
 assert.equal((await call({action:'compliance'})).status,401);
 const add=async title=>(await (await call({action:'add',title,details:'Sample'},true)).json()).id;
 const a=await add('A'),b=await add('B');
 const grant=async(email,id,active=true)=>assert.equal((await call({action:'access',email,active,ids:[id],expires:Date.now()+86400000,version:active?0:1},true)).status,200);
 await grant(email,a);await grant(second,b);
 const login=async email=>{
  await call({action:'code',email});assert.equal((await call({action:'verify',email,code:mail.get(email)})).status,400);
  const r=await call({action:'verify',email,code:mail.get(email),agreement:'confidential-2027-01'});
  assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);return r.headers.get('set-cookie').split(';')[0]
 };
 const firstCookie=await login(email),secondCookie=await login(second);
 const list=cookie=>call({action:'list',email:second,admin:true},false,cookie);
 assert.deepEqual((await (await list(firstCookie)).json()).items.map(x=>x.title),['A']);
 assert.deepEqual((await (await list(secondCookie)).json()).items.map(x=>x.title),['B']);
 await grant(email,a,false);
 assert.equal((await list(firstCookie)).status,401);
 assert.equal((await list(secondCookie)).status,200);
 await call({action:'logout'},false,secondCookie);
 assert.equal((await list(secondCookie)).status,401);
});
