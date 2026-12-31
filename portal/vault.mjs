import { DurableObject } from 'cloudflare:workers';
export default {fetch(){return new Response(null,{status:404})}};
export class InvestorVault extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  this.store=ctx.storage;
  this.store.sql.exec(`
CREATE TABLE IF NOT EXISTS people(email TEXT PRIMARY KEY, active INTEGER, expires INTEGER, version INTEGER);
CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY, title TEXT, details TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS files(id TEXT, part INTEGER, data BLOB, PRIMARY KEY(id,part));
CREATE TABLE IF NOT EXISTS grants(email TEXT,id TEXT,PRIMARY KEY(email,id));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,email TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS codes(email TEXT PRIMARY KEY,hash TEXT,expires INTEGER,attempts INTEGER);
CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,n INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS audit(at INTEGER,actor TEXT,action TEXT,subject TEXT);
  `);
 }
 async fetch(request){
  const input=await request.json();
  const result=this.store.transactionSync(()=>execute(this.store.sql,input));
  return Response.json(result);
 }
}
export function execute(sql,{admin,actor,token,ip,hash,newToken,body:b},now=Date.now()){
 const query=(s,...a)=>Array.from(sql.exec(s,...a));
 const first=(...a)=>query(...a)[0];
 const fail=(code=400)=>({code});
 const email=String(b.email||'').trim().toLowerCase();
 const valid=email.length<=254&&/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email);
 const audit=(action,subject)=>query('INSERT INTO audit VALUES(?,?,?,?)',now,actor,action,subject);
 const person=e=>first('SELECT * FROM people WHERE email=?',e);
 const allowed=e=>first('SELECT * FROM people WHERE email=? AND active=1 AND expires>?',e,now);
 const revoke=e=>{
  for(const t of ['sessions','codes','grants'])query('DELETE FROM '+t+' WHERE email=?',e);
 };
 const id=String(b.id||'');
 for(const t of ['sessions','limits','codes'])query('DELETE FROM '+t+' WHERE expires<=?',now);
 query('DELETE FROM audit WHERE at<?',now-180*86400000);
 if(admin){
  if(b.action==='list')return {people:query('SELECT * FROM people ORDER BY email'),items:query('SELECT * FROM items ORDER BY created DESC'),grants:query('SELECT * FROM grants'),audit:query('SELECT * FROM audit ORDER BY at DESC LIMIT 40')};
  if(b.action==='access'){
   if(!valid||!Array.isArray(b.ids)||b.ids.length>200||typeof b.active!=='boolean')return fail();
   const current=person(email);
   if((current?.version||0)!==b.version)return fail(409);
   if(b.active&&(!Number.isSafeInteger(b.expires)||b.expires<=now||b.expires>now+366*86400000))return fail();
   const ids=new Set(b.active?b.ids:[]);
   for(const i of ids)if(typeof i!=='string'||!first('SELECT id FROM items WHERE id=?',i))return fail(409);
   revoke(email);
   query('INSERT OR REPLACE INTO people VALUES(?,?,?,?)',email,+b.active,b.active?b.expires:0,b.version+1);
   for(const i of ids)query('INSERT INTO grants VALUES(?,?)',email,i);
   audit(b.active?'Access saved':'Access revoked',email+' · '+ids.size+' items');
   return {ok:true};
  }
  if(b.action==='add'){
   if(typeof b.title!=='string'||!b.title.trim()||b.title.length>120)return fail();
   const uuid=crypto.randomUUID();
   if(b.pdf){
    if(typeof b.pdf!=='string'||b.pdf.length>6990508)return fail();
    let data;try{data=atob(b.pdf)}catch{return fail()}
    if(!data.startsWith('%PDF-')||data.length>5242880||!data.slice(-2048).includes('%%EOF'))return fail();
    for(let i=0;i<data.length;i+=524288)query('INSERT INTO files VALUES(?,?,?)',uuid,i,Uint8Array.from(data.slice(i,i+524288),c=>c.charCodeAt(0)).buffer);
   }else if(typeof b.details!=='string'||!b.details.trim()||b.details.length>3000)return fail();
   query('INSERT INTO items VALUES(?,?,?,?)',uuid,b.title.trim(),b.pdf?null:b.details.trim(),now);
   audit('Added privately',b.title);return {ok:true,id:uuid};
  }
  if(b.action==='withdraw'){
   const item=first('SELECT title FROM items WHERE id=?',id);if(!item)return fail(404);
   query('UPDATE people SET version=version+1 WHERE email IN (SELECT email FROM grants WHERE id=?)',id);
   for(const t of ['grants','files','items'])query('DELETE FROM '+t+' WHERE id=?',id);
   audit('Removed from library',item.title);return {ok:true};
  }
 }else{
  const limit=(key,max,ttl)=>{
   query('INSERT INTO limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1',key,now+ttl);
   return first('SELECT n FROM limits WHERE key=?',key).n>max;
  };
  if(b.action==='code'){
   if(!valid||limit('send:'+ip,10,900000)||!allowed(email)||limit('mail:'+email,1,60000)||limit('hour:'+email,6,3600000))return {};
   query('INSERT OR REPLACE INTO codes VALUES(?,?,?,0)',email,hash,now+600000);return {send:email};
  }
  if(b.action==='verify'){
   if(!valid||limit('verify:'+ip,25,900000)||!allowed(email))return fail(401);
   const row=first('SELECT * FROM codes WHERE email=?',email);
   if(!row||row.attempts>=5)return fail(401);
   query('UPDATE codes SET attempts=attempts+1 WHERE email=?',email);
   if(!hash||row.hash!==hash)return fail(401);
   query('DELETE FROM codes WHERE email=?',email);
   query('INSERT INTO sessions VALUES(?,?,?)',newToken,email,now+1800000);
   actor=email;audit('Signed in','Investor portal');return {ok:true};
  }
  if(b.action==='logout'){query('DELETE FROM sessions WHERE token=?',token);return {ok:true}}
  const session=first('SELECT email FROM sessions WHERE token=?',token);
  if(!session||!allowed(session.email))return fail(401);
  actor=session.email;
  if(b.action==='list')return {email:actor,items:query('SELECT i.* FROM items i JOIN grants g ON i.id=g.id WHERE g.email=? ORDER BY created DESC',actor)};
 }
 if(b.action==='download'){
  const item=first('SELECT * FROM items WHERE id=?',id);
  if(!item||item.details!==null||(!admin&&!first('SELECT id FROM grants WHERE email=? AND id=?',actor,id)))return fail(404);
  const parts=query('SELECT data FROM files WHERE id=? ORDER BY part',id);
  const bytes=parts.map(p=>{const arr=new Uint8Array(p.data);let str='';for(let i=0;i<arr.length;i+=8192)str+=String.fromCharCode(...arr.subarray(i,i+8192));return str}).join('');
  audit('Downloaded',item.title);return {pdf:btoa(bytes)};
 }
 return fail(403);
}
