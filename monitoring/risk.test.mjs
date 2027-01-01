import '../assets/compliance.js';
import test from 'node:test';
import assert from 'node:assert/strict';
test('stale and unavailable data never passes and quarterly reminders work',()=>{
 const now=Date.now(),day=86400000;
 const r=adexRisk({at:now-10*day,checks:{consent:[]}},{privacy:{at:now-95*day,status:'reviewed'},rights:{at:now-80*day,status:'reviewed'}},now);
 assert.ok(r.tests.every(t=>t.state==='Unverified'));
 assert.equal(r.tasks.find(t=>t.id==='privacy').state,'Overdue');
 assert.equal(r.tasks.find(t=>t.id==='rights').state,'Due soon');
 assert.equal(adexRisk({at:now,checks:{consent:['blocked']}},{},now).tests[0].state,'Review');
});