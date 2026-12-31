import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Public monitor files contain only lookup metadata',()=>{
  const read = name => JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
  const hoa = read('hoa-portals.json');
  assert.ok(JSON.stringify(hoa)==='{"accounts":[]}');
  const registry = read('county-tax-registry.json');
  assert.ok(Object.keys(registry).join()==='properties' && registry.properties.length>0);
  for(const p of registry.properties){
    assert.ok(Object.keys(p).sort().join() === 'propertyId,state,taxPortalUrl');
    assert.ok(/^[a-z0-9-]+$/.test(p.propertyId) && /^[A-Z]{2}$/.test(p.state));
    const url = new URL(p.taxPortalUrl);
    assert.ok(url.protocol==='https:' && p.taxPortalUrl===url.origin+'/');
  }
});
