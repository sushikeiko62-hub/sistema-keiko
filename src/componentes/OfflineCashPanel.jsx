import {useEffect,useRef,useState} from 'react';
import {isPending,firstPending,failureKind,pendingCount,retryConflict,listUserJournals,encryptPending,importPending} from '../lib/offlineJournal.js';
import {loadOfflineCashJournal,recordOfflineCashSale,syncOfflineCashSales} from '../lib/offlineCashSync.js';
import {prepareOfflineCashSale} from '../lib/offlineCashSale.js';
import {recordOfflineAction} from '../lib/offlineActions.js';
import {reviewPending} from '../lib/offlineReview.js';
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
   const publish=(journal,status,error='')=>{if(stillActive())setState({scopeId:captured.scopeId,status,pending:pendingCount(journal),entries:journal.entries.filter(isPending).map(x=>({id:x.id,createdAt:x.createdAt,state:x.state,totalCents:x.data?.quote?.totalCents,operation:x.data?.operation||'venta',target:x.projection?.target,error:x.error,reviewState:x.reviewState})),error});};
   try{
    let journal=await loadOfflineCashJournal(captured.scope);
    if(!stillActive())return;
    if(firstPending(journal)?.state==='conflict'){
     try{journal=await reviewPending({scope:captured.scope,client:supabase,stillActive,refreshCloud:captured.refreshCloud});}
     catch(e){publish(journal,'conflict','Revisión pendiente: '+e.message);return;}
     if(firstPending(journal)?.state==='conflict'){publish(journal,'conflict','Revisión manual requerida. No repitas el cobro.');return;}
    }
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
 const capture=async(items,payments,details={})=>{
  if(!enabled||!scope||state.scopeId!==scopeId||state.status!=='offline'||saveBusy.current||busy.current)throw Error('No está disponible la captura sin conexión');
  saveBusy.current=true;
  try{
   const input={user,jornada,db,items,payments,details,requestId:crypto.randomUUID()};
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
 const retry=async(id)=>{
  if(!enabled||!scope||state.scopeId!==scopeId||state.status!=='conflict'||busy.current||saveBusy.current)throw Error('No se puede reintentar ahora');
  saveBusy.current=true;
  try{await retryConflict(scope,id);setState(s=>({...s,status:'checking',error:''}));}finally{saveBusy.current=false;}
 };
 const submitReview=async(id)=>{
  if(!enabled||!scope||busy.current||saveBusy.current||state.entries[0]?.id!==id||state.entries[0]?.state!=='conflict')throw Error('No se puede enviar la revisión ahora');
  const current=scopeId;saveBusy.current=true;
  try{
   await reviewPending({scope,client:supabase,submit:true,refreshCloud,stillActive:()=>latest.current.scopeId===current});
   if(latest.current.scopeId===current)setState(s=>({...s,status:'checking'}));
  }finally{saveBusy.current=false;}
 };
 const backup=async(passphrase)=>{
  if(!enabled||!user?.id)throw Error('Inicia sesión');
  const identity=user.id;
  const encrypted=await encryptPending(await listUserJournals(identity),passphrase);
  if(latest.current.user?.id!==identity)throw Error('La sesión cambió');
  const url=URL.createObjectURL(new Blob([encrypted],{type:'application/json'}));
  try{const a=document.createElement('a');a.href=url;a.download='keiko-pendientes-cifrados.json';a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 };
 const restore=async(file,passphrase)=>{
  if(!enabled||!scope||busy.current||saveBusy.current||file.size>20000000)throw Error('No se puede recuperar el respaldo ahora');
  const current=scopeId;saveBusy.current=true;
  try{
   const serialized=await file.text();
   if(latest.current.scopeId!==current)throw Error('La sesión cambió');
   const count=await importPending(scope,serialized,passphrase);
   if(latest.current.scopeId===current)setState(s=>({...s,status:'checking'}));
   return count;
  }finally{saveBusy.current=false;}
 };
 return {enabled,state:state.scopeId===scopeId?state:initial,capture,captureAction,retry,backup,restore,submitReview};
}
export function OfflineCashPanel({offline,user,jornada,db,items,origin,tableId,customer,address,phone,onCaptured}){
 const [usd,setUsd]=useState(''),[bs,setBs]=useState(''),[message,setMessage]=useState(''),[saving,setSaving]=useState(false);
 if(!offline.enabled)return null;
 const {state}=offline;
 const payments=[{method:'Efectivo USD',amountEntered:usd},{method:'Efectivo Bs',amountEntered:bs}].filter(x=>x.amountEntered!=='');
 let preview=null,problem='';
 try{if(items.length&&payments.length)preview=prepareOfflineCashSale({user,jornada,db,items,payments,details:{origin,tableId,customer,address,phone},requestId:'preview'}).data.quote;}catch(e){problem=e.message;}
 const label={checking:'Comprobando nube',connected:'Conectado a la nube',offline:'Sin conexión a Supabase',syncing:'Sincronizando',conflict:'Revisión requerida',blocked:'Sesión o almacenamiento no disponible'}[state.status]||state.status;
 return <section className="notice compact" aria-label="Sincronización de ventas de prueba">
  <strong>{label} · {state.pending} pendientes</strong>
  <small>Modo experimental QA: ventas en efectivo recibidas en mostrador, mesa o delivery. No registra cobros futuros al repartir. No confirma pagos bancarios ni envía nuevas ventas a cocina hasta sincronizar. Si un cobro anterior perdió su respuesta, compruébalo antes de volver a registrarlo.</small>
  {state.error&&<p role="status">{state.error}</p>}
  {state.status==='offline'&&['local','delivery'].includes(origin)&&<div>
   <label>Efectivo USD recibido<input type="number" min="0.01" step="0.01" value={usd} onChange={e=>setUsd(e.target.value)}/></label>
   <label>Efectivo Bs recibido<input type="number" min="0.01" step="0.01" value={bs} onChange={e=>setBs(e.target.value)}/></label>
   {preview&&<p>Total: ${(preview.totalCents/100).toFixed(2)} · Vuelto USD: ${(preview.changeUsdCents/100).toFixed(2)} · Vuelto Bs: {preview.changeBs}</p>}
   {problem&&<p>{problem}</p>}
   <button type="button" className="btn primary" disabled={!preview||saving} onClick={async()=>{
    if(!window.confirm('Confirma que recibiste el efectivo. La venta quedará pendiente de sincronización.'))return;
    setSaving(true);setMessage('');
    try{const e=await offline.capture(items,payments,{origin,tableId,customer,address,phone});onCaptured();setUsd('');setBs('');setMessage('Guardada en este equipo: '+e.id+'. No vuelvas a cobrar esta venta.');}
    catch(e){setMessage(e.message);}finally{setSaving(false);}
   }}>Guardar venta en este equipo</button>
  </div>}
  <OfflineReview offline={offline}/>
  {message&&<p role="status">{message}</p>}
  {state.entries.map(e=><p key={e.id}><small>{e.id} · {e.createdAt} · {e.operation||'venta'} · ${((e.totalCents||0)/100).toFixed(2)} · {e.state}{e.error?' · '+e.error:''}</small></p>)}
 </section>;
}

export function OfflineReview({offline}){
 const [pass,setPass]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[file,setFile]=useState(null);
 if(!offline?.enabled)return null;
 const first=offline.state.entries[0];
 const run=async(fn)=>{if(busy)return;setBusy(true);setMsg('');try{await fn();}catch(e){setMsg(e.message);}finally{setBusy(false);}};
 return <div>
 {first?.state==='conflict'&&<p role="status">Operación {first.id}: {first.error||'Revisión requerida'}</p>}
 {first?.state==='conflict'&&first.reviewState!=='open'&&<button type="button" className="btn muted" disabled={busy} onClick={()=>void run(async()=>{await offline.submitReview(first.id);setMsg('Operación enviada a conciliación. No repitas el cobro.');})}>Enviar a revisión del dueño</button>}
 {first?.state==='conflict'&&first.reviewState!=='open'&&<button type="button" className="btn muted" disabled={busy} onClick={()=>{if(window.confirm('¿Ya revisaste el conflicto? Se reintentará la misma operación sin cambiar datos ni repetir el cobro.'))void run(()=>offline.retry(first.id));}}>Reintentar operación original</button>}
 <details><summary>Respaldo cifrado de operaciones pendientes de mi cuenta</summary><label>Clave de respaldo (mínimo 12 caracteres)<input type="password" autoComplete="new-password" value={pass} onChange={e=>setPass(e.target.value)}/></label><button type="button" className="btn muted" disabled={busy||pass.length<12} onClick={()=>void run(async()=>{try{await offline.backup(pass);setMsg('Respaldo generado. Conserva la clave en un lugar seguro.');}finally{setPass('');}})}>Exportar respaldo cifrado</button><label>Recuperar respaldo de mi cuenta y sede<input type="file" accept="application/json,.json" onChange={e=>setFile(e.target.files?.[0]||null)}/></label><button type="button" className="btn muted" disabled={busy||!file||pass.length<12} onClick={()=>void run(async()=>{try{const n=await offline.restore(file,pass);setMsg(n+' operaciones recuperadas para revisión.');}finally{setPass('');setFile(null);}})}>Recuperar respaldo cifrado</button><p className="help">No borra ni confirma operaciones. La revisión de caja sigue siendo necesaria.</p></details>
 {msg&&<p role="status">{msg}</p>}
 </div>;
}
