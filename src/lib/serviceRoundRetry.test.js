import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingServiceRound,sendServiceRound,isTableService} from './serviceRoundRetry.js';
const scope={userId:'cajera',branchId:'central'}, data={branchId:'central',tableId:'t1',items:[{productId:'p',qty:1,note:'Sin picante'}]};
function fixture(){
 const m=new Map(),storage={getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 let count=0,queue=Promise.resolve();
 const locks={request:(k,fn)=>{const task=queue.then(fn);queue=task.catch(()=>{});return task;}};
 return {storage,locks,uuid:()=>String(++count)};
}
test('solo mesa elegida o cuenta abierta usa el flujo de consumo',()=>{
 assert.equal(isTableService('local','',null),false);
 assert.equal(isTableService('delivery','t1',null),false);
 assert.equal(isTableService('local','t1',null),true);
 assert.equal(isTableService('local','',{}),true);
});
test('caída después de enviar conserva solicitud y no autoriza una segunda tanda',async()=>{
 const f=fixture(),receipts=new Map();let calls=0;
 const server=async(action,payload,id)=>{
  assert.equal(action,'service_add');assert.deepEqual(payload,data);
  if(!receipts.has(id)){receipts.set(id,{id:'cuenta'});calls++;throw Error('Failed to fetch');}
  return receipts.get(id);
 };
 await assert.rejects(sendServiceRound(scope,data,server,f),/Failed to fetch/);
 const held=pendingServiceRound(scope,f.storage);
 assert.deepEqual(held.data,data);
 assert.equal(pendingServiceRound({...scope,branchId:'other'},f.storage),null);
 await assert.rejects(sendServiceRound(scope,{...data,items:[{productId:'q',qty:1}]},server,f),/sin confirmar/);
 assert.equal((await sendServiceRound(scope,null,server,f)).id,'cuenta');
 assert.equal(calls,1);assert.equal(pendingServiceRound(scope,f.storage),null);
});
test('rechazo SQL definitivo libera para corregir y un éxito permite siguiente ronda',async()=>{
 const f=fixture();const err=Object.assign(Error('Producto no disponible'),{code:'P0001'});
 await assert.rejects(sendServiceRound(scope,data,async()=>{throw err},f),/Producto/);
 assert.equal(pendingServiceRound(scope,f.storage),null);
 let ids=[];const send=async(a,d,id)=>{ids.push(id);return {id:'cuenta'};};
 await sendServiceRound(scope,data,send,f);await sendServiceRound(scope,data,send,f);
 assert.notEqual(ids[0],ids[1]);
});
