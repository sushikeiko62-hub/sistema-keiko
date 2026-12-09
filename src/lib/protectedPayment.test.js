import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {prepareProtectedPayment,recordProtectedPayment} from './protectedPayment.js';
import {encryptPending,decryptPending,mergeRecoveredJournal,emptyJournal,appendEntry,replaceEntry,replayJournal} from './offlineJournal.js';
const scope={userId:'cash',branchId:'central'},now='2026-12-09T12:00:00Z',requestId='e2cec467-79bb-41e3-819f-ee3ee5cde6f8';
const fixture=()=>({user:{id:'cash',active:true,role:'cashier',permissions:['ventas']},jornada:{...scope,day:'2026-12-09'},db:{orders:[{id:'order',branchId:'central',status:'pending',version:4}],sessions:[{id:'shift',branchId:'central',openedBy:'cash'}],settings:{bsPerUsd:300,bcvRateMeta:{moneda:'EUR'}}},data:{branchId:'central',orderId:'order',payments:[{method:'Pago móvil',amountEntered:3600,reference:'1234'}]},requestId,now});
test('durable online payment preserves original order version, branch, shift, rate and payment reference',()=>{
 const e=prepareProtectedPayment(fixture());
 assert.equal(e.data.operation,'submitted_payment');assert.deepEqual(e.data.expected,{version:4,shiftId:'shift',rate:300});assert.equal(e.data.payload.payments[0].reference,'1234');
 assert.throws(()=>prepareProtectedPayment({...fixture(),jornada:{...scope,day:'2026-12-08'}}));
});
test('a second capture is blocked until the original payment is resolved',async()=>{
 let journal=emptyJournal(scope);const opts={locks:{request:async(_k,fn)=>fn()},mutate:async(_s,fn)=>{journal=fn(journal);}};
 await recordProtectedPayment(fixture(),opts);
 await assert.rejects(recordProtectedPayment({...fixture(),requestId:'another'},opts),/No repitas/);
 assert.equal(journal.entries.length,1);
});
test('encrypted backup authenticates bytes, preserves IDs and merges without duplicating or replacing',async()=>{
 const e=prepareProtectedPayment(fixture());const j=appendEntry(emptyJournal(scope),e);
 const pass='fixture-password-123';
 const encrypted=await encryptPending([j],pass,webcrypto);
 assert.doesNotMatch(encrypted,/1234|submitted_payment/);
 const decoded=await decryptPending(encrypted,pass,webcrypto);
 const recovered=mergeRecoveredJournal(emptyJournal(scope),scope,decoded);
 assert.equal(recovered.added,1);assert.equal(recovered.journal.entries[0].id,requestId);assert.equal(recovered.journal.entries[0].state,'conflict');
 assert.equal(mergeRecoveredJournal(recovered.journal,scope,decoded).added,0);
 const synced=replaceEntry(j,requestId,{state:'synced'});
 assert.equal(mergeRecoveredJournal(synced,scope,decoded).journal.entries[0].state,'synced');
 await assert.rejects(decryptPending(encrypted,'different-password',webcrypto),/incorrecta/);
 const tampered=JSON.parse(encrypted);tampered.data[0]^=1;
 await assert.rejects(decryptPending(JSON.stringify(tampered),pass,webcrypto),/alterado/);
 assert.throws(()=>mergeRecoveredJournal(emptyJournal({...scope,branchId:'other'}),{...scope,branchId:'other'},decoded));
 const altered=structuredClone(decoded);altered[0].entries[0].data.payload.payments[0].amountEntered=100;
 assert.throws(()=>mergeRecoveredJournal(j,scope,altered),/datos distintos/);
});
test('submitted payment retries identical data after acknowledgement loss',async()=>{
 const e=prepareProtectedPayment(fixture());let j=appendEntry(emptyJournal(scope),e),commits=0,fail=true;const receipts=new Map();
 const args={scope,locks:{request:async(_k,fn)=>fn()},read:async()=>j,patch:async(_s,id,p)=>{j=replaceEntry(j,id,p);},send:async(_a,data,id)=>{
  if(!receipts.has(id)){receipts.set(id,structuredClone(data));commits++;}
  assert.deepEqual(receipts.get(id),e.data);
  if(fail){fail=false;throw Object.assign(Error('Failed to fetch'),{status:503});}return {result:{id:'order'}};
 },confirmed:async()=>{}};
 assert.equal((await replayJournal(args)).state,'transport');assert.equal(j.entries[0].state,'pending');
 assert.equal((await replayJournal(args)).state,'connected');assert.equal(commits,1);
});
