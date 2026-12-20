import test from 'node:test';
import assert from 'node:assert/strict';
import {isOpenService,canChargeService,serviceRows,serviceCart,kitchenRows} from './servicioMesa.js';
import {detectarNuevosPedidosMesa} from './avisosMesa.js';
const service={id:'a',branchId:'central',status:'pending',service:true,origin:'local',serviceBatches:[{id:'b1',status:'delivered',source:'staff'},{id:'b2',status:'pending',source:'qr'}],items:[{productId:'p',qty:1,note:'Sin camarones',batchId:'b1'},{productId:'p',qty:2,note:'Para llevar',batchId:'b2'}]};
test('una cuenta, tandas independientes y cobro tras entrega',()=>{
 assert.equal(isOpenService(service),true);
 assert.equal(canChargeService(service),false);
 const rows=serviceRows([service]);assert.equal(rows.length,2);assert.equal(rows[1].items.length,1);assert.equal(rows[1].items[0].note,'Para llevar');assert.equal(rows[1].orderId,'a');
 assert.equal(canChargeService({...service,serviceBatches:service.serviceBatches.map(b=>({...b,status:'delivered'}))}),true);
 assert.deepEqual(serviceRows([{...service,status:'delivered',paidAt:'now'}]),[]);
});
test('alerta por cada tanda QR y notas separadas',()=>{
 assert.equal(detectarNuevosPedidosMesa([service],new Set(['a-b1']),'central')[0].id,'a-b2');
 assert.deepEqual(serviceCart(service.items),[{productId:'p',qty:1,note:'Sin camarones'},{productId:'p',qty:2,note:'Para llevar'}]);
});
test('cocina recibe tanda confirmada sin pago y respeta sucursal',()=>{
 const unpaid={...service,serviceBatches:[{id:'b1',status:'approved',source:'staff'},{id:'b2',status:'pending',source:'qr'}]};
 const rows=kitchenRows([unpaid],'central');
 assert.equal(rows.length,1);assert.equal(rows[0].batchId,'b1');assert.equal(rows[0].status,'approved');assert.equal(rows[0].paidAt,undefined);
 assert.equal(kitchenRows([unpaid],'otra-sucursal').length,0);
});
