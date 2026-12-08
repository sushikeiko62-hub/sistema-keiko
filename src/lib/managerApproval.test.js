import test from 'node:test';
import assert from 'node:assert/strict';
import {withApproval} from './managerApproval.js';
test('autorización usa solo el token temporal y cierre local sin cambiar el token de la cajera',async()=>{
 const cashier={token:'cashier-token',jornada:'central'};
 const calls=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  return {ok:true,json:async()=>url.includes('/token?')?{access_token:'manager-token',user:{id:'manager'}}:{result:'ok'}};
 };
 const result=await withApproval({url:'https://example.invalid',key:'public',email:'manager@example.invalid',password:'test-only',fetcher},async(call,id)=>{
  assert.equal(id,'manager');return call('/rest/v1/rpc/keiko_operate',{method:'POST',body:'{}'});
 });
 assert.equal(result.result,'ok');
 assert.equal(calls[1].opts.headers.Authorization,'Bearer manager-token');
 assert.equal(calls[2].opts.headers.Authorization,'Bearer manager-token');
 assert.match(calls[2].url,/logout\?scope=local$/);
 assert.deepEqual(cashier,{token:'cashier-token',jornada:'central'});
});
test('error de autorización limpia exclusivamente la sesión temporal',async()=>{
 const calls=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  return {ok:!url.includes('/rpc/'),json:async()=>url.includes('/token?')?{access_token:'manager-token',user:{id:'manager'}}:{message:'Sin permiso'}};
 };
 await assert.rejects(withApproval({url:'https://example.invalid',key:'public',email:'manager@example.invalid',password:'test-only',fetcher},call=>call('/rest/v1/rpc/keiko_operate',{method:'POST'})),/Sin permiso/);
 assert.match(calls.at(-1).url,/logout\?scope=local$/);
 assert.equal(calls.at(-1).opts.headers.Authorization,'Bearer manager-token');
});
test('credenciales incorrectas no ejecutan ni cierran ninguna sesión',async()=>{
 let requests=0;
 await assert.rejects(withApproval({url:'https://example.invalid',key:'public',email:'manager@example.invalid',password:'invalid',fetcher:async()=>{requests++;return {ok:false};}},()=>assert.fail('No se debe ejecutar')),/Credenciales no válidas/);
 assert.equal(requests,1);
});
