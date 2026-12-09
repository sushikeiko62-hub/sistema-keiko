import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareOfflineCashSale} from './offlineCashSale.js';
import {emptyJournal,appendEntry,replaceEntry,replayJournal,newEntry,failureKind} from './offlineJournal.js';
const now='2026-12-09T12:00:00Z';
const scope={userId:'cash',branchId:'central'};
const fixture=()=>({user:{id:'cash',active:true,role:'cashier',permissions:['ventas']},jornada:{...scope,day:'2026-12-09'},db:{branches:[{id:'central',active:true}],sessions:[{id:'shift',branchId:'central',openedBy:'cash',closedAt:null}],products:[{id:'roll',available:true,price:12}],settings:{bsPerUsd:300,bcvRateMeta:{moneda:'EUR',consultadoEn:'2026-12-09T08:00:00Z'}}},items:[{productId:'roll',qty:1,note:'sin salsa'}],payments:[{method:'Efectivo USD',amountEntered:20}],requestId:'fixture-request',now});
test('captures exact cash amount, change, price, shift and actor without confirming a cloud sale',()=>{
 const e=prepareOfflineCashSale(fixture());assert.equal(e.state,'pending');assert.equal(e.data.quote.totalCents,1200);assert.equal(e.data.quote.changeUsdCents,800);assert.equal(e.data.sessionId,'shift');assert.equal(e.data.capturedAt,now);assert.equal(e.projection.status,'pending_sync');assert.deepEqual(e.scope,scope);
});
test('mixed cash retains rate and rounds bolivar payment consistently',()=>{
 const f=fixture();f.payments=[{method:'Efectivo USD',amountEntered:5},{method:'Efectivo Bs',amountEntered:2200}];const e=prepareOfflineCashSale(f);assert.equal(e.data.quote.rate,300);assert.equal(e.data.quote.changeBs,100);
});
test('rejects unverified electronic payments, old rates, other cashier and expired shift',()=>{
 for(const change of [f=>{f.payments[0].method='Zelle';},f=>{f.payments=[{method:'Efectivo Bs',amountEntered:3600}];f.db.settings.bcvRateMeta.consultadoEn='2026-12-01T12:00:00Z';},f=>{f.db.sessions[0].openedBy='other';},f=>{f.jornada.day='2026-12-08';},f=>{f.user.permissions=[];}]){
  const f=fixture();change(f);assert.throws(()=>prepareOfflineCashSale(f));
 }
});
test('credentials cannot be written to journal, authorization failure cannot be replayed as outage',()=>{
 assert.throws(()=>newEntry({scope,action:'create_order',data:{branchId:'central',nested:{password:'not-real'}},id:'x'}));
 assert.equal(failureKind({code:'42501',message:'connection not allowed'}),'conflict');
 assert.equal(failureKind({status:401,message:'network'}),'auth');
 assert.equal(failureKind({status:503}),'transport');
 assert.equal(failureKind(new TypeError('programming bug')),'conflict');
});
test('lost acknowledgement after commit replays same request identifier and never deletes pending sale',async()=>{
 const e=prepareOfflineCashSale(fixture());let j=appendEntry(emptyJournal(scope),e);let commits=0;const receipts=new Map();let first=true;const calls=[];
 const args={scope,locks:{request:async(_k,fn)=>fn()},read:async()=>j,patch:async(_s,id,p)=>{j=replaceEntry(j,id,p);},send:async(_a,_d,id)=>{calls.push(id);if(!receipts.has(id)){commits++;receipts.set(id,{result:{id:'real-sale'}});}if(first){first=false;throw Object.assign(Error('Failed to fetch'),{status:503});}return receipts.get(id);},confirmed:async()=>{}};
 assert.equal((await replayJournal(args)).state,'transport');assert.equal(j.entries[0].state,'pending');
 assert.equal((await replayJournal(args)).state,'connected');assert.equal(j.entries[0].state,'synced');assert.equal(commits,1);assert.deepEqual(calls,[e.id,e.id]);
});
test('a conflict blocks later queued work without deleting it',async()=>{
 const e=prepareOfflineCashSale(fixture());let j=appendEntry(appendEntry(emptyJournal(scope),e),{...e,id:'later'});let sends=0;
 const args={scope,locks:{request:async(_k,fn)=>fn()},read:async()=>j,patch:async(_s,id,p)=>{j=replaceEntry(j,id,p);},send:async()=>{sends++;throw Error('Precio cambió');},confirmed:async()=>{}};
 assert.equal((await replayJournal(args)).state,'conflict');assert.equal((await replayJournal(args)).state,'conflict');assert.equal(sends,1);assert.deepEqual(j.entries.map(x=>x.state),['conflict','pending']);
});

test('offline table and prepaid direct delivery retain correct origin and validate branch',()=>{
 const f=fixture();f.db.tables=[{id:'t',active:true,branchId:'central'},{id:'foreign',active:true,branchId:'other'}];
 const t=prepareOfflineCashSale({...f,details:{origin:'local',tableId:'t'}});
 assert.equal(t.data.tableId,'t');assert.equal(t.data.origin,'local');
 assert.throws(()=>prepareOfflineCashSale({...f,details:{origin:'local',tableId:'foreign'}}),/Mesa/);
 const d=prepareOfflineCashSale({...f,details:{origin:'delivery',customer:'QA',address:'Dirección QA',phone:'000000'}});assert.equal(d.data.origin,'delivery');assert.equal(d.data.tableId,null);assert.equal(d.data.customer,'QA');
 assert.throws(()=>prepareOfflineCashSale({...f,details:{origin:'delivery'}}),/Completa/);
});
