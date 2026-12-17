// A round must be registered before the first RPC, and retried with the original
// request ID and payload after an ambiguous failure. Never stores credentials.
export function serviceRoundKey(scope){
 if(!scope?.userId||!scope?.branchId)throw Error('Confirma usuario y sede antes de enviar una tanda.');
 return 'keiko-service-round-v513:'+JSON.stringify([scope.userId,scope.branchId]);
}
export function pendingServiceRound(scope,storage=globalThis.localStorage){
 const raw=storage.getItem(serviceRoundKey(scope));
 if(!raw)return null;
 const record=JSON.parse(raw);
 if(!record?.id||record?.data?.branchId!==scope.branchId||!Array.isArray(record.data.items))throw Error('Tanda local inválida; consulta al administrador.');
 return record;
}
export function isTableService(origin,tableId,appendOrder){
 return !!appendOrder || (origin==='local'&&!!tableId);
}
export async function sendServiceRound(scope,data,send,{storage=globalThis.localStorage,locks=globalThis.navigator?.locks,uuid=()=>crypto.randomUUID()}={}){
 const key=serviceRoundKey(scope);
 if(!locks?.request)throw Error('Bloqueo seguro de tandas no disponible en este navegador.');
 return locks.request(key,async()=>{
  let record=pendingServiceRound(scope,storage);
  if(record&&data)throw Error('Hay una tanda sin confirmar. Reintenta la tanda original antes de agregar productos.');
  if(!record){
   if(!data)return null;
   if(data.branchId!==scope.branchId||!Array.isArray(data.items)||!data.items.length)throw Error('Tanda o sede inválida.');
   record={id:uuid(),data:structuredClone(data)};
   storage.setItem(key,JSON.stringify(record));
  }
  try{
   const result=await send('service_add',record.data,record.id);
   if(!result?.id)throw Error('Respuesta de tanda no confirmada.');
   storage.removeItem(key);
   return result;
  }catch(error){
   // These SQL errors prove the transaction was rejected, after receipt lookup.
   // Any ambiguous/auth/transport error retains the original request for retries.
   if(['P0001','22023'].includes(error?.code))storage.removeItem(key);
   throw error;
  }
 });
}
