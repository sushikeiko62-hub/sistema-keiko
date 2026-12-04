import test from 'node:test';
import assert from 'node:assert/strict';
import { ordenesMesaPendientes, detectarNuevosPedidosMesa, sonarAvisoPedido } from './avisosMesa.js';

const pedidos = [
  {id:'qr-1',origin:'mesa',status:'pending',branchId:'central'},
  {id:'qr-2',origin:'mesa',status:'pending',branchId:'central'},
  {id:'caja-1',origin:'local',status:'pending',branchId:'central'},
  {id:'qr-pagado',origin:'mesa',status:'approved',branchId:'central'},
  {id:'otra-sede',origin:'mesa',status:'pending',branchId:'norte'}
];
test('el aviso incluye solo QR pendientes de la sucursal',()=> {
  assert.deepEqual(ordenesMesaPendientes(pedidos).map(o=>o.id),['qr-1','qr-2']);
});
test('no anuncia pedidos ya vistos',()=> {
  assert.deepEqual(detectarNuevosPedidosMesa(pedidos,new Set(['qr-1'])).map(o=>o.id),['qr-2']);
});
test('un pedido nuevo vuelve a avisar al cambiar de revisión',()=> {
  const vistos=new Set(['qr-1','qr-2']);
  assert.deepEqual(detectarNuevosPedidosMesa([...pedidos,{id:'qr-3',origin:'mesa',status:'pending',branchId:'central'}],vistos).map(o=>o.id),['qr-3']);
});
test('no anuncia pedidos pagados ni cancelados',()=> {
  assert.deepEqual(detectarNuevosPedidosMesa([{id:'1',origin:'mesa',status:'cancelled'},{id:'2',origin:'mesa',status:'ready'}]),[]);
});
test('sin audio disponible no lanza error',()=> assert.equal(sonarAvisoPedido(null),false));
