import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('full payments include escrow once and land taxes only add the uncovered portion',()=>{
 const c=vm.createContext({console,document:{body:{dataset:{page:'finance'}},getElementById:()=>null,addEventListener(){}}});
 vm.runInContext(readFileSync(new URL('../finance.js',import.meta.url),'utf8'),c);
 vm.runInContext("plans={'co-demo':{monthly:1200,fee:200,biweekly:600},land:{monthly:500,taxIncluded:10,fee:15},'ca-demo':{monthly:1500,fee:300}}",c);
 const cost=(id,tax)=>vm.runInContext("computeMonthlyPL({id:'"+id+"'},{tax:"+tax+",hoa:100},'2027-01').expenses",c);
 assert.equal(cost('co-demo',1800),1400);
 assert.equal(cost('ca-demo',2400),1600);
 assert.equal(cost('land',180),605);
 assert.equal(cost('land',100),600);
});