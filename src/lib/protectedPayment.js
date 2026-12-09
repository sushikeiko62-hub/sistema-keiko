// Preserve an already-confirmed-by-cashier payment attempt before its first RPC.
import {newEntry,mutateJournal,appendEntry,scopeKey,pendingCount} from './offlineJournal.js';
import {fechaVenezuela} from './corteDelivery.js';
import {tasaOperativaBs} from './redondeoBs.js';
export function prepareProtectedPayment({user,jornada,db,data,requestId,now=new Date().toISOString()}){
 const branchId=jornada?.branchId;
 if(!user?.active||!(user.role==='owner'||user.permissions?.includes('ventas'))||jornada?.userId!==user.id||jornada.day!==fechaVenezuela(new Date(now))||!branchId||data.branchId!==branchId)throw Error('Jornada no autorizada');
 const order=db.orders?.find(o=>o.id===data.orderId&&o.branchId===branchId&&o.status==='pending');
 const shift=db.sessions?.find(s=>s.branchId===branchId&&!s.closedAt&&s.openedBy===user.id);
 if(!order||!Number.isSafeInteger(order.version)||!shift)throw Error('Comanda o caja no confirmadas');
 if(!Array.isArray(data.payments))throw Error('Pagos inválidos');
 const usesBs=data.payments.some(p=>['Efectivo Bs','Pago móvil','Transferencia','Punto de venta'].includes(p.method));
 const rate=usesBs?tasaOperativaBs(db.settings?.bsPerUsd):null;
 if(usesBs&&(!rate||db.settings?.bcvRateMeta?.moneda!=='EUR'))throw Error('Tasa no verificada');
 return newEntry({scope:{userId:user.id,branchId},action:'offline_action',id:requestId,now,
  data:{userId:user.id,branchId,workDay:jornada.day,capturedAt:now,operation:'submitted_payment',payload:structuredClone(data),expected:{version:order.version,shiftId:shift.id,rate}},
  projection:{status:'pending_sync',operation:'submitted_payment',target:order.id}});
}
export async function recordProtectedPayment(input,{locks=globalThis.navigator?.locks,mutate=mutateJournal}={}){
 const entry=prepareProtectedPayment(input);
 if(!locks?.request)throw Error('Bloqueo seguro no disponible');
 return locks.request('keiko-sync:'+scopeKey(entry.scope),async()=>{
  await mutate(entry.scope,j=>{
   if(pendingCount(j))throw Error('Hay operaciones pendientes. No repitas el cobro.');
   return appendEntry(j,entry);
  });
  return entry;
 });
}
