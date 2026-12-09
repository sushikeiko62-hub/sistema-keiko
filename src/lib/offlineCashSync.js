// Only the V5.12 cash-sale endpoint may be replayed by this pilot.
import {isPending,mutateJournal,appendEntry,readJournal,replayJournal,scopeKey} from './offlineJournal.js';
import {prepareOfflineCashSale} from './offlineCashSale.js';

export async function recordOfflineCashSale(input,{locks=globalThis.navigator?.locks,mutate=mutateJournal}={}){
 const e=prepareOfflineCashSale(input);
 if(!locks?.request)throw Error('Este navegador no admite bloqueo seguro entre pestañas');
 return locks.request('keiko-sync:'+scopeKey(e.scope),async()=>{await mutate(e.scope,j=>{if(j.entries.some(x=>isPending(x)&&['open_shift','close_shift','submitted_payment'].includes(x.data?.operation)))throw Error('Apertura, cierre o cobro enviado pendiente: no recibas más efectivo');return appendEntry(j,e);});return e;});
}
export async function syncOfflineCashSales({scope,client,confirmed,stillActive=()=>true,locks,read,patch}){
 if(!client||typeof confirmed!=='function')throw Error('Sincronización no configurada');
 const send=async(action,data,id)=>{
   if(!stillActive()||!['offline_cash_sale','offline_action'].includes(action)||data.userId!==scope.userId||data.branchId!==scope.branchId)throw Object.assign(Error('Cuenta, sede u operación no autorizada'),{status:403});
   const {data:auth,error:authError}=await client.auth.getUser();
   if(authError)throw authError;
   if(!stillActive()||auth?.user?.id!==scope.userId)throw Object.assign(Error('Vuelve a iniciar sesión con la cuenta que registró la venta'),{status:401});
   const {data:result,error,status}=await client.rpc(action==='offline_cash_sale'?'keiko_offline_cash_sale':'keiko_offline_action',{p_data:data,p_request_id:id});
   if(error)throw Object.assign(new Error(error.message||'Error de sincronización'),{code:error.code,status});
   if(action==='offline_cash_sale'?(result?.result?.offlineRequestId!==id||result.result.cashierId!==scope.userId||result.result.branchId!==scope.branchId):(result?.offlineRequestId!==id||result.actorId!==scope.userId||result.branchId!==scope.branchId))throw Error('Recibo no corresponde a la venta: requiere revisión');
   return result;
 };
 return replayJournal({scope,send,confirmed:async(result,row)=>{if(!stillActive())throw Error('La sesión cambió');await confirmed(result,row);},...(locks?{locks}:{}),...(read?{read}:{}),...(patch?{patch}:{})});
}
export const loadOfflineCashJournal=readJournal;
