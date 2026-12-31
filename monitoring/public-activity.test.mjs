import test from 'node:test';
import assert from 'node:assert/strict';
import {adexNotice} from './public-activity.mjs';
globalThis.window={};
await import('../assets/data.js');
const inv=window.ADEX_DATA;
const notice=(eventType,data={},path='/')=>adexNotice({eventType,data,path},{city:'<unsafe>'},inv,new Date('2026-12-31T17:13:00Z'));
test('public pages only, escaped location, Pacific time',()=>{
 const m=notice('page_view');
 assert.match(m.text,/9:13 AM PST/);
 assert.ok(!m.html.includes('<unsafe>'));
 for(const path of ['/admin.html','/finance.html','/property.html','/land.html','/contact.html?email=x'])assert.ok(!notice('page_view',{},path));
});
test('only deliberate searches, results include zero and clear',()=>{
 assert.ok(!notice('lands_filter'));
 assert.ok(!notice('properties_filter',{applied:true,country:'<script>'}));
 assert.match(notice('lands_filter',{applied:true,county:'Nye County',minA:2,maxA:3}).text,/Pahrump/);
 assert.match(notice('lands_filter',{applied:true,minA:500}).text,/0 of/);
 assert.match(notice('properties_filter',{applied:true,country:'Nigeria'}).text,/2 of/);
 assert.match(notice('properties_filter',{applied:true}).text,/Filters cleared/);
});
test('all listing names and links come from the public inventory',()=>{
 for(const key of ['lands','rentals'])for(const item of inv[key]){
 const m=notice(key==='lands'?'view_land':'view_rental',{id:item.id,name:'untrusted'});
 assert.ok(m.subject.includes(item.name)&&m.html.includes('?id='+item.id)&&!m.text.includes('untrusted'));
 }
 assert.ok(!notice('view_land',{id:'missing'}));
});
