// Capture only actions whose authority and preconditions can be rechecked on the server.
import {newEntry,mutateJournal,appendEntry,scopeKey} from './offlineJournal.js';
import {fechaVenezuela} from './corteDelivery.js';
import {redondearBs} from './redondeoBs.js';
import {financeEnvelope,offlineFinanceActions} from './offlineFinance.js';
const allowed=new Set(['open_shift','close_shift','cash_move','order_status','delivery_status_v5','stock_move',...Array.from(offlineFinanceActions,x=>'finance_'+x)]);
export function prepareOfflineAction({user,jornada,db,action,data,requestId,now=new Date().toISOString()}){
 if(!allowed.has(action)||!user?.active||jornada?.userId!==user.id||!jornada.branchId||jornada.day!==fechaVenezuela(new Date(now))||data.branchId!==jornada.branchId)throw Error('Operación no disponible sin conexión');
 const branchId=jornada.branchId,scope={userId:user.id,branchId};
 const can=k=>user.role==='owner'||user.permissions?.includes(k);
 let payload,expected,target;
 if(action.startsWith('finance_')){
  ({payload,expected,target}=financeEnvelope({action:action.slice(8),data:data.financeData,db,user,branchId}));
 }else if(action==='open_shift'||action==='close_shift'){
  if(!can('caja'))throw Error('Sin permiso de caja');
  const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=999999999&&Math.abs(n*100-Math.round(n*100))<1e-5;
  if(action==='open_shift'){
   if(db.sessions?.some(s=>s.branchId===branchId&&!s.closedAt)||!valid(data.openingBs)||!valid(data.openingUsd))throw Error('Apertura inválida o caja ya abierta');
   payload={branchId,openingBs:data.openingBs,openingUsd:data.openingUsd};expected={noOpenShift:true};
  }else{
   const s=db.sessions?.find(s=>s.id===data.sessionId&&s.openedBy===user.id&&s.branchId===branchId&&!s.closedAt);
   if(!s||!valid(data.countedBs)||!valid(data.countedUsd))throw Error('Conteo inválido o caja no confirmada');
   payload={branchId,sessionId:s.id,countedBs:data.countedBs,countedUsd:data.countedUsd};expected={openedAt:s.openedAt};
  }
  target='shift:'+branchId;
 }else if(action==='cash_move'){
  if(!can('caja'))throw Error('Sin permiso de caja');
  const s=db.sessions?.find(s=>s.id===data.sessionId&&s.openedBy===user.id&&s.branchId===branchId&&!s.closedAt);
  const reason=String(data.reason||'').trim(),amount=Number(data.amount);
  if(!s||!['in','out'].includes(data.type)||!['Bs','USD'].includes(data.currency)||!Number.isFinite(amount)||amount<=0||amount>999999999||Math.abs(amount*100-Math.round(amount*100))>1e-5||reason.length<3||reason.length>200)throw Error('Movimiento inválido o caja no confirmada');
  if(data.currency==='Bs'&&redondearBs(amount)<=0)throw Error('Monto redondeado inválido');
  payload={branchId,sessionId:s.id,type:data.type,currency:data.currency,amount,reason};expected={openedAt:s.openedAt};target=null;
 }else if(action==='stock_move'){
  if(!can('sucursal'))throw Error('Sin permiso de inventario');
  const ingredient=db.ingredients?.find(x=>x.id===data.ingredientId);
  const quantity=Number(data.quantity),reason=String(data.reason||'').trim();
  if(!ingredient||!['entrada','salida','merma'].includes(data.kind)||!Number.isFinite(quantity)||quantity<=0||quantity>999999999||Math.abs(quantity*10000-Math.round(quantity*10000))>1e-5||reason.length<3||reason.length>250)throw Error('Movimiento de inventario inválido');
  payload={branchId,ingredientId:ingredient.id,kind:data.kind,quantity,reason};expected={unit:ingredient.unit};target=null;
 }else{
  const o=db.orders?.find(x=>x.id===data.orderId&&x.branchId===branchId);
  if(!o||!Number.isSafeInteger(o.version))throw Error('Comanda no confirmada');
  if(action==='order_status'){
   if(!can('cocina')||!((o.status==='approved'&&data.status==='preparing')||(o.status==='preparing'&&data.status==='ready')))throw Error('Transición de cocina no autorizada');
  }else if(user.role!=='delivery'||o.driverId!==user.id||o.status!=='ready'||!((o.deliveryStatus==='assigned'&&data.status==='on_way')||(['assigned','on_way'].includes(o.deliveryStatus)&&data.status==='delivered')))throw Error('Entrega no autorizada');
  payload={branchId,orderId:o.id,status:data.status};expected={version:o.version,status:o.status,deliveryStatus:o.deliveryStatus??null};target=o.id;
 }
 return newEntry({scope,action:'offline_action',id:requestId,now,data:{userId:user.id,branchId,workDay:jornada.day,capturedAt:now,operation:action,payload,expected},projection:{status:'pending_sync',target,operation:action}});
}
export async function recordOfflineAction(input,{locks=globalThis.navigator?.locks,mutate=mutateJournal}={}){
 const e=prepareOfflineAction(input);
 if(!locks?.request)throw Error('Bloqueo seguro no disponible');
 return locks.request('keiko-sync:'+scopeKey(e.scope),async()=>{
  await mutate(e.scope,j=>{
   if(j.entries.some(x=>x.state!=='synced'&&['close_shift','open_shift','submitted_payment'].includes(x.data?.operation)))throw Error('Hay una apertura, cierre o cobro enviado pendiente. Espera confirmación antes de seguir.');
   if(e.projection.target&&j.entries.some(x=>x.state!=='synced'&&x.projection?.target===e.projection.target))throw Error('Esta comanda ya tiene un cambio pendiente. No lo repitas.');
   return appendEntry(j,e);
  });
  return e;
 });
}
