import test from 'node:test';
import assert from 'node:assert/strict';
import {agregarProveedor,crearGasto,pagarGasto} from './gastosV5.js';
const owner={id:'o',role:'owner',active:true};
const base={branches:[{id:'central',active:true}],suppliers:[{id:'s',active:true}],orders:[],sessions:[{id:'cash',branchId:'central',openedAt:'2026-12-01',openingUsd:100,openingBs:500,movements:[]}]};
const input={branchId:'central',type:'supplier',supplierId:'s',description:'Compra arroz',currency:'USD',total:5000,paid:0,method:'Efectivo USD'};
const ids={id:'g',at:'2026-12-04',paymentId:'p'};
test('gasto a crédito no reduce caja',()=>{const s=crearGasto(base,input,owner,ids);assert.equal(s.expenses[0].balance,5000);assert.equal(s.sessions[0].movements.length,0);assert.equal(base.expenses,undefined);});
test('gasto parcial y abono reducen caja solo por el dinero entregado',()=>{const s=crearGasto(base,{...input,paid:2000},owner,ids);const t=pagarGasto(s,{expenseId:'g',amount:3000,method:'Efectivo USD',id:'p2',at:'2026-12-04'},owner);assert.equal(t.expenses[0].balance,0);assert.deepEqual(t.sessions[0].movements.map(x=>x.amount),[20,30]);assert.throws(()=>pagarGasto(t,{expenseId:'g',amount:1,method:'Efectivo USD',id:'p3'},owner));});
test('Zinli no afecta efectivo físico',()=>{const s=crearGasto(base,{...input,paid:5000,method:'Zinli'},owner,ids);assert.equal(s.expenses[0].status,'paid');assert.equal(s.sessions[0].movements.length,0);});
test('bloquea pago sin efectivo suficiente, sin turno o sin permiso',()=>{assert.throws(()=>crearGasto({...base,sessions:[]},{...input,paid:100},owner,ids));assert.throws(()=>crearGasto({...base,sessions:[{...base.sessions[0],openingUsd:0}]},{...input,paid:100},owner,ids));assert.throws(()=>crearGasto(base,input,{...owner,role:'cashier'},ids));});
test('proveedor válido y abono no duplicado',()=>{const s=agregarProveedor(base,{id:'new',name:'Pescadería'},owner);assert.equal(s.suppliers.length,2);assert.throws(()=>agregarProveedor(s,{id:'new',name:'Otro'},owner));assert.throws(()=>crearGasto(base,{...input,supplierId:'bad'},owner,ids));const t=crearGasto(base,{...input,paid:1000},owner,ids);assert.throws(()=>pagarGasto(t,{expenseId:'g',amount:100,method:'Efectivo USD',id:'p'},owner));});

test('compra a crédito aumenta inventario una sola vez, abonar no cambia stock',()=>{const original={...base,ingredients:[{id:'i',stock:2}],stockMovements:[]};const s=crearGasto(original,{...input,inventoryReceipt:{ingredientId:'i',quantity:3}},owner,ids);assert.equal(s.ingredients[0].stock,5);assert.equal(s.stockMovements.length,1);const t=pagarGasto(s,{expenseId:'g',amount:1000,method:'Zinli',id:'p2',at:'2026-12-04'},owner);assert.equal(t.ingredients[0].stock,5);assert.equal(t.stockMovements.length,1);assert.throws(()=>crearGasto(s,input,owner,ids));});

test('gasto compartido sin sede, compra única y pago posterior desde otra caja',()=>{
 const initial={...base,branches:[...base.branches,{id:'delivery',active:true}],ingredients:[{id:'i',stock:2}],sessions:[...base.sessions,{id:'cash2',branchId:'delivery',openedAt:'2026-12-01',openingUsd:50,movements:[]}]};
 const s=crearGasto(initial,{...input,branchId:null,inventoryReceipt:{ingredientId:'i',quantity:3}},owner,ids);
 assert.equal(s.expenses.length,1);assert.equal(s.expenses[0].scope,'shared');assert.equal(s.expenses[0].branchId,null);assert.equal(s.ingredients[0].stock,5);
 assert.throws(()=>pagarGasto(s,{expenseId:'g',amount:100,method:'Efectivo USD',id:'bad',at:'2026-12-04'},owner));
 const t=pagarGasto(s,{expenseId:'g',amount:2000,method:'Efectivo USD',cashBranchId:'delivery',id:'p2',at:'2026-12-04'},owner);
 assert.equal(t.expenses.length,1);assert.equal(t.expenses[0].balance,3000);assert.equal(t.ingredients[0].stock,5);
 assert.equal(t.sessions[0].movements.length,0);assert.equal(t.sessions[1].movements[0].amount,20);
 assert.equal(t.expenses[0].payments[0].cashBranchId,'delivery');
});
