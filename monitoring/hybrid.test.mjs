import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../assets/system-health.js';
test('Health excludes skipped jobs and does not claim an old pass is current',()=>{
 const now=Date.now(),sample={path:'.github/workflows/hoa-auth-check.yml',head_branch:'main',status:'completed',created_at:new Date(now).toISOString(),updated_at:new Date(now).toISOString(),conclusion:'success'};
 const state=jobs=>globalThis.adexSystem.describe(jobs,now)[2].status;
 assert.equal(state([]),'Unavailable');
 assert.equal(state([sample]),'Passed');
 assert.equal(state([{...sample,conclusion:'skipped'},{...sample,conclusion:'failure'}]),'Failed');
 assert.equal(state([{...sample,updated_at:new Date(now-48*3600000).toISOString()}]),'Stale');
});
test('Quota levels and expired snapshots',()=>{
 const now=Date.now(),q={at:now,day:new Date(now).toISOString().slice(0,10),kvWrites:900,kvLists:800,d1Writes:60000,d1Reads:1500};
 const lines=adexSystem.quota(q,now).join(' ');
 for(const state of ['Critical','Advisory','Warning','Normal'])assert.ok(lines.includes(state));
 assert.match(adexSystem.quota(q,now+86400000)[0],/Waiting/);
});