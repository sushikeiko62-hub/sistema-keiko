import {redondearCentimosBs} from './redondeoBs.js';
import {registrarGasto,abonarGasto,METODOS_V5} from './reglasV5.js';
function check(ok,msg){if(!ok)throw Error(msg);}
const cashCurrency=method=>method==='Efectivo Bs'?'Bs':method==='Efectivo USD'?'USD':null;
function cashOut(state,record,actor,amount,method,at,id,cashBranchId){
 const currency=cashCurrency(method);
 if(!currency||!amount)return;
 branchCheck(state,cashBranchId);
 const session=(state.sessions||[]).find(s=>!s.closedAt&&s.branchId===cashBranchId);
 check(session,'Abre una caja en la sucursal para pagar en efectivo');
 const paid=(state.orders||[]).filter(o=>o.paidAt&&o.paidAt>=session.openedAt&&o.branchId===session.branchId);
 const field=currency==='USD'?'cashImpactUsd':'cashImpactBs';
 const opening=currency==='USD'?session.openingUsd:session.openingBs;
 const balance=Math.round((Number(opening||0)+paid.flatMap(o=>o.payments||[]).reduce((n,p)=>n+Number(p[field]||0),0)+(session.movements||[]).filter(m=>m.currency===currency).reduce((n,m)=>n+(m.type==='in'?1:-1)*Number(m.amount),0))*100);
 check(balance>=amount,'Efectivo insuficiente para el gasto');
 session.movements=[...(session.movements||[]),{id,date:at,type:'out',currency,amount:amount/100,reason:'Pago de gasto '+record.id,expenseId:record.id,by:actor.id}];
}
function authorize(actor){check(actor?.active&&actor.role==='owner','Solo el dueño registra gastos en esta etapa');}
function unique(rows,id){check(typeof id==='string'&&id.length>0&&!rows.some(r=>r.id===id),'Identificador duplicado o inválido');}
function branchCheck(state,id){check((state.branches||[]).some(b=>b.id===id&&b.active),'Sucursal inválida');}
export function agregarProveedor(state,input,actor){
 authorize(actor);const next=structuredClone(state);next.suppliers??=[];unique(next.suppliers,input.id);
 check(typeof input.name==='string'&&input.name.trim().length>=2,'Nombre de proveedor obligatorio');
 next.suppliers.push({id:input.id,name:input.name.trim(),phone:String(input.phone||'').trim(),rif:String(input.rif||'').trim(),active:true,by:actor.id});return next;
}
export function crearGasto(state,input,actor,{id,at,paymentId}){
 authorize(actor);const next=structuredClone(state);next.expenses??=[];if(input.branchId!=null)branchCheck(next,input.branchId);unique(next.expenses,id);
 if(input.supplierId)check((next.suppliers||[]).some(s=>s.id===input.supplierId&&s.active),'Proveedor inválido');
 const adjusted=input.currency==='VES'?{...input,total:redondearCentimosBs(input.total),paid:redondearCentimosBs(input.paid)}:input;
 const record=registrarGasto({...adjusted,scope:'shared',id,at},actor);
 record.originalTotalCents=input.total;record.originalPaidCents=input.paid;record.roundingAdjustmentCents=record.total-input.total;
 const paymentBranch=input.cashBranchId??input.branchId??null;
 record.payments=[];
 if(record.paid){check(typeof paymentId==='string'&&paymentId.length>0,'Falta identificador de pago');cashOut(next,record,actor,record.paid,record.method,at,paymentId,paymentBranch);record.payments.push({id:paymentId,amount:record.paid,method:record.method,at,by:actor.id,cashBranchId:cashCurrency(record.method)?paymentBranch:null});}
 const receipts=input.inventoryReceipts??(input.inventoryReceipt?[input.inventoryReceipt]:[]);
 check(Array.isArray(receipts)&&receipts.length<=50,'Entradas inválidas');
 if(receipts.length)check(['supplier','purchase'].includes(input.type),'Usa compras o proveedores');
 let sum=0;const saved=[];
 for(const [n,row] of receipts.entries()){
  const quantity=Number(row.quantity);
  check(Number.isFinite(quantity)&&quantity>0&&quantity<=1e8&&Number(quantity.toFixed(4))===quantity,'Entrada de inventario inválida');
  const cost=row.costCents;
  if(input.inventoryReceipts)check(Number.isSafeInteger(cost)&&cost>=0,'Costo de ingrediente inválido');sum+=Number(cost||0);
  let ingredient=(next.ingredients||[]).find(i=>i.id===row.ingredientId);
  if(!row.ingredientId){const name=String(row.name||'').trim();check(name.length>=2&&name.length<=120&&['g','kg','unidad','ml','l'].includes(row.unit),'Ingrediente nuevo inválido');next.ingredients??=[];check(!next.ingredients.some(i=>i.name.trim().toLowerCase()===name.toLowerCase()),'Ingrediente ya existe');ingredient={id:'ingredient-'+id+'-'+n,name,unit:row.unit,stock:0,min:0,unitCostUsd:0};next.ingredients.push(ingredient);}
  check(ingredient&&!saved.some(x=>x.ingredientId===ingredient.id),'Ingrediente inválido o repetido');
  check(Number.isFinite(Number(ingredient.stock||0)),'Stock inválido');
  ingredient.stock=Number((Number(ingredient.stock||0)+quantity).toFixed(4));
  next.stockMovements??=[];next.stockMovements.unshift({id:'expense-stock-'+id+'-'+n,ingredientId:ingredient.id,qty:quantity,type:'entrada',reason:'Compra '+id,expenseId:id,branchId:null,at,by:actor.id});
  saved.push({ingredientId:ingredient.id,quantity,costCents:cost??null});
 }
 check(sum<=input.total,'Los costos superan el total de la compra');if(saved.length)record.inventoryReceipts=saved;if(input.inventoryReceipt)record.inventoryReceipt=input.inventoryReceipt;
 next.expenses.push(record);return next;
}
export function pagarGasto(state,{expenseId,amount,method,id,at,cashBranchId},actor){
 authorize(actor);const next=structuredClone(state);const ix=(next.expenses||[]).findIndex(e=>e.id===expenseId);check(ix>=0,'Gasto inexistente');
 const expense=next.expenses[ix];const paymentBranch=cashBranchId??expense.branchId??null;unique((next.expenses||[]).flatMap(e=>e.payments||[]),id);
 check(amount>0&&amount<=expense.balance,'Abono inválido');const originalAmountCents=amount;
 const actual=expense.currency==='VES'?redondearCentimosBs(amount):amount;
 const applied=amount===expense.balance?amount:Math.min(actual,expense.balance);
 const {expense:updated}=abonarGasto(expense,applied,method,actor);cashOut(next,expense,actor,actual,method,at,id,paymentBranch);
 updated.payments=[...(expense.payments||[]),{id,amount:actual,appliedCents:applied,originalAmountCents,roundingAdjustmentCents:actual-applied,method,at,by:actor.id,cashBranchId:cashCurrency(method)?paymentBranch:null}];next.expenses[ix]=updated;return next;
}
export const metodosGastos=METODOS_V5;
