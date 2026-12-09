import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPending} from './offlineReview.js';
import {emptyJournal,appendEntry,replaceEntry,newEntry,pendingCount,firstPending} from './offlineJournal.js';
const scope={userId:'u',branchId:'central'},id='60000000-0000-4000-8000-000000000001';
const original=newEntry({scope,action:'offline_cash_sale',id,data:{userId:'u',branchId:'central',quote:{totalCents:2000}}});
const setup=()=>{let j=appendEntry(emptyJournal(scope),{...original,state:'conflict'});return {get:()=>j,args:{scope,locks:{request:async(_k,fn)=>fn()},read:async()=>j,patch:async(_s,id,p)=>{j=replaceEntry(j,id,p);},refreshCloud:async()=>true}};};
test('owner decision is not equivalent to posting, preserves original intent and prevents replay',async()=>{
 const s=setup();await reviewPending({...s.args,client:{rpc:async()=>({data:{requestId:id,state:'manual_resolved',reviewerId:'owner',note:'Revisión documentada',evidence:'receipt-123'}})}});
 assert.equal(s.get().entries[0].state,'manual_resolved');assert.deepEqual(s.get().entries[0].data,original.data);assert.equal(pendingCount(s.get()),0);assert.equal(firstPending(s.get()),null);
});
test('receipt must match ID and cloud refresh before marking synced',async()=>{
 const s=setup();await assert.rejects(reviewPending({...s.args,client:{rpc:async()=>({data:{requestId:'other',state:'posted'}})}}),/corresponde/);
 await assert.rejects(reviewPending({...s.args,refreshCloud:async()=>false,client:{rpc:async()=>({data:{requestId:id,state:'posted'}})}}),/verificar/);
 assert.equal(s.get().entries[0].state,'conflict');
 await reviewPending({...s.args,client:{rpc:async()=>({data:{requestId:id,state:'posted'}})}});
 assert.equal(s.get().entries[0].state,'synced');
});
test('open review stays pending and retry uses same immutable identifier',async()=>{
 const s=setup();await reviewPending({...s.args,submit:true,client:{rpc:async(name,args)=>{assert.equal(name,'keiko_offline_review_submit');assert.deepEqual(args.p_request,original.data);return {data:{requestId:id,state:'open'}};}}});
 assert.equal(s.get().entries[0].state,'conflict');assert.equal(s.get().entries[0].reviewState,'open');
 await reviewPending({...s.args,client:{rpc:async()=>({data:{requestId:id,state:'retry_allowed'}})}});
 assert.equal(s.get().entries[0].state,'pending');assert.equal(s.get().entries[0].id,id);
});
