import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCashierCache,canRestoreCashier} from './offlineRecovery.js';
import {prepareOfflineAction,recordOfflineAction} from './offlineActions.js';
import {emptyJournal} from './offlineJournal.js';
const now='2026-12-09T12:00:00Z',scope={userId:'a',branchId:'central'};
const f=()=>({user:{id:'a',name:'Caja',role:'cashier',active:true,permissions:['ventas','caja'],password:'never-store'},jornada:{...scope,mode:'worker',day:'2026-12-09'},db:{branches:[{id:'central',active:true},{id:'other',active:true}],users:[{id:'other',password:'secret'}],products:[{id:'p',available:true,name:'Roll',price:12,recipe:[{ingredientId:'secret'}]}],sessions:[{id:'s',branchId:'central',openedBy:'a',openedAt:'2026-12-09T11:00:00Z',movements:[{reason:'private'}]}],orders:[{id:'o',customer:'private',branchId:'central',status:'approved',version:1}],settings:{bsPerUsd:300},ingredients:[]},requestId:'x',now});
test('recovery contains only cashier-specific sanitized data, rejects other users and expired sessions',()=>{
 const x=f(),t=Date.parse(now);const c=buildCashierCache({...x,revision:1,now:t});const session={user:{id:'a'},expires_at:t/1000+3600};
 assert.ok(canRestoreCashier(c,session,t));assert.equal(c.db.orders.length,0);assert.equal(c.db.sessions[0].movements.length,0);assert.equal(c.db.branches.length,1);assert.doesNotMatch(JSON.stringify(c),/never-store|private|secret/);
 assert.equal(canRestoreCashier(c,{...session,user:{id:'other'}},t),false);assert.equal(canRestoreCashier(c,session,t+3600001),false);
 assert.equal(buildCashierCache({...x,user:{...x.user,role:'owner'},now:t}),null);
});
test('cash move preserves scope and checks owned cash shift',()=>{
 const x=f(),data={branchId:'central',sessionId:'s',type:'out',currency:'USD',amount:5,reason:'Compra menor'};
 const e=prepareOfflineAction({...x,action:'cash_move',data});assert.equal(e.data.expected.openedAt,x.db.sessions[0].openedAt);assert.equal(e.state,'pending');
 assert.throws(()=>prepareOfflineAction({...x,action:'cash_move',data:{...data,sessionId:'other'}}));
 assert.throws(()=>prepareOfflineAction({...x,action:'close_shift',data}));
});
test('kitchen refuses unauthorized transitions and duplicate pending change',async()=>{
 const x=f();x.user={...x.user,role:'kitchen',permissions:['cocina']};
 const input={...x,action:'order_status',data:{branchId:'central',orderId:'o',status:'preparing'}};
 let journal=emptyJournal(scope);const opts={locks:{request:async(_k,fn)=>fn()},mutate:async(_s,fn)=>{journal=fn(journal);}};
 await recordOfflineAction(input,opts);
 await assert.rejects(recordOfflineAction({...input,requestId:'other'},opts),/ya tiene/);
 assert.throws(()=>prepareOfflineAction({...input,data:{...input.data,status:'delivered'}}));
});
