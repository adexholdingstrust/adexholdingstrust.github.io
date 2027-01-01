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