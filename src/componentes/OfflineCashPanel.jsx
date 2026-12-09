import {useEffect,useRef,useState} from 'react';
import {failureKind,pendingCount} from '../lib/offlineJournal.js';
import {loadOfflineCashJournal,recordOfflineCashSale,syncOfflineCashSales} from '../lib/offlineCashSync.js';
import {prepareOfflineCashSale} from '../lib/offlineCashSale.js';
import {recordOfflineAction} from '../lib/offlineActions.js';
import {supabase} from '../lib/supabase';

// Experimental feature: explicitly enabled in isolated QA only.
export const offlineCashQA=import.meta.env.VITE_KEIKO_OFFLINE_QA==='true';
const initial={scopeId:'',status:'checking',pending:0,error:'',entries:[]};
export function useOfflineCash({enabled,user,jornada,db,refreshCloud,needsRefresh=false}){
 const [state,setState]=useState(initial);
 const scope=user?.id&&jornada?.branchId?{userId:user.id,branchId:jornada.branchId}:null;
 const scopeId=scope?JSON.stringify([scope.userId,scope.branchId]):'';
 const latest=useRef(null);latest.current={scopeId,scope,user,jornada,db,refreshCloud,needsRefresh};
 const busy=useRef(false);
 const saveBusy=useRef(false);
 useEffect(()=>{
  if(!enabled||!scopeId||!supabase)return;
  let active=true;
  setState({...initial,scopeId});
  const tick=async()=>{
   if(!active||busy.current||saveBusy.current)return;
   busy.current=true;
   const captured=latest.current;
   const stillActive=()=>active&&latest.current.scopeId===captured.scopeId;
   const publish=(journal,status,error='')=>{if(stillActive())setState({scopeId:captured.scopeId,status,pending:pendingCount(journal),entries:journal.entries.filter(x=>x.state!=='synced').map(x=>({id:x.id,createdAt:x.createdAt,state:x.state,totalCents:x.data?.quote?.totalCents,operation:x.data?.operation||'venta',target:x.projection?.target,error:x.error})),error});};
   try{
    const journal=await loadOfflineCashJournal(captured.scope);
    if(!stillActive())return;
    if(journal.entries.some(x=>x.state==='conflict')){publish(journal,'conflict','Revisión manual requerida. No repitas el cobro.');return;}
    let check;
    try{
     const {data,error,status}=await supabase.rpc('keiko_operator_snapshot');
     if(error)throw Object.assign(new Error(error.message),{code:error.code,status});
     const j=data?.payload?.workSession;
     if(j?.userId!==captured.scope.userId||j?.branchId!==captured.scope.branchId||j?.day!==captured.jornada.day)throw Object.assign(Error('La jornada cambió'),{status:401});
     check=true;
    }catch(e){publish(journal,failureKind(e)==='transport'?'offline':'blocked',e.message);return;}
    if(!check||!stillActive())return;
    if(pendingCount(journal)){
     publish(journal,'syncing');
     const result=await syncOfflineCashSales({scope:captured.scope,client:supabase,stillActive,confirmed:async()=>{if(!await captured.refreshCloud())throw Error('No se confirmó la actualización de la nube');}});
     const next=await loadOfflineCashJournal(captured.scope);
     publish(next,result.state==='connected'?'connected':result.state==='transport'?'offline':result.state==='auth'?'blocked':'conflict',result.error||'');
    }else {
     if(captured.needsRefresh&&!await captured.refreshCloud()){publish(journal,'blocked','No se pudo recuperar la sesión online');return;}
     publish(journal,'connected');
    }
   }catch(e){if(stillActive())setState(s=>({...s,status:'blocked',error:e.message}));}
   finally{busy.current=false;}
  };
  void tick();
  const timer=setInterval(tick,5000);
  window.addEventListener('online',tick);
  window.addEventListener('offline',tick);
  return ()=>{active=false;clearInterval(timer);window.removeEventListener('online',tick);window.removeEventListener('offline',tick);};
 },[enabled,scopeId]);
 const capture=async(items,payments)=>{
  if(!enabled||!scope||state.scopeId!==scopeId||state.status!=='offline'||saveBusy.current||busy.current)throw Error('No está disponible la captura sin conexión');
  saveBusy.current=true;
  try{
   const input={user,jornada,db,items,payments,requestId:crypto.randomUUID()};
   const e=await recordOfflineCashSale(input);
   // The durable write already succeeded. A failed status read must never encourage a second capture.
   setState(s=>({...s,pending:s.pending+1,entries:[...s.entries,{id:e.id,createdAt:e.createdAt,state:e.state,totalCents:e.data.quote.totalCents}]}));
   return e;
  }finally{saveBusy.current=false;}
 };
 const captureAction=async(action,data)=>{
  if(!enabled||!scope||state.scopeId!==scopeId||state.status!=='offline'||saveBusy.current||busy.current||needsRefresh)throw Error('No está disponible el registro local de esta operación');
  saveBusy.current=true;
  try{
   const e=await recordOfflineAction({user,jornada,db,action,data,requestId:crypto.randomUUID()});
   setState(s=>({...s,pending:s.pending+1,entries:[...s.entries,{id:e.id,createdAt:e.createdAt,state:e.state,operation:action,target:e.projection.target}]}));
   return e;
  }finally{saveBusy.current=false;}
 };
 return {enabled,state:state.scopeId===scopeId?state:initial,capture,captureAction};
}
export function OfflineCashPanel({offline,user,jornada,db,items,origin,tableId,onCaptured}){
 const [usd,setUsd]=useState(''),[bs,setBs]=useState(''),[message,setMessage]=useState(''),[saving,setSaving]=useState(false);
 if(!offline.enabled)return null;
 const {state}=offline;
 const payments=[{method:'Efectivo USD',amountEntered:usd},{method:'Efectivo Bs',amountEntered:bs}].filter(x=>x.amountEntered!=='');
 let preview=null,problem='';
 try{if(items.length&&payments.length)preview=prepareOfflineCashSale({user,jornada,db,items,payments,requestId:'preview'}).data.quote;}catch(e){problem=e.message;}
 const label={checking:'Comprobando nube',connected:'Conectado a la nube',offline:'Sin conexión a Supabase',syncing:'Sincronizando',conflict:'Revisión requerida',blocked:'Sesión o almacenamiento no disponible'}[state.status]||state.status;
 return <section className="notice compact" aria-label="Sincronización de ventas de prueba">
  <strong>{label} · {state.pending} pendientes</strong>
  <small>Modo experimental QA: ventas nuevas de mostrador en efectivo. No confirma pagos bancarios ni envía nuevas ventas a cocina hasta sincronizar. Si un cobro anterior perdió su respuesta, compruébalo antes de volver a registrarlo.</small>
  {state.error&&<p role="status">{state.error}</p>}
  {state.status==='offline'&&origin==='local'&&!tableId&&<div>
   <label>Efectivo USD recibido<input type="number" min="0.01" step="0.01" value={usd} onChange={e=>setUsd(e.target.value)}/></label>
   <label>Efectivo Bs recibido<input type="number" min="0.01" step="0.01" value={bs} onChange={e=>setBs(e.target.value)}/></label>
   {preview&&<p>Total: ${(preview.totalCents/100).toFixed(2)} · Vuelto USD: ${(preview.changeUsdCents/100).toFixed(2)} · Vuelto Bs: {preview.changeBs}</p>}
   {problem&&<p>{problem}</p>}
   <button type="button" className="btn primary" disabled={!preview||saving} onClick={async()=>{
    if(!window.confirm('Confirma que recibiste el efectivo. La venta quedará pendiente de sincronización.'))return;
    setSaving(true);setMessage('');
    try{const e=await offline.capture(items,payments);onCaptured();setUsd('');setBs('');setMessage('Guardada en este equipo: '+e.id+'. No vuelvas a cobrar esta venta.');}
    catch(e){setMessage(e.message);}finally{setSaving(false);}
   }}>Guardar venta en este equipo</button>
  </div>}
  {message&&<p role="status">{message}</p>}
  {state.entries.map(e=><p key={e.id}><small>{e.id} · {e.createdAt} · ${((e.totalCents||0)/100).toFixed(2)} · {e.state}{e.error?' · '+e.error:''}</small></p>)}
 </section>;
}
