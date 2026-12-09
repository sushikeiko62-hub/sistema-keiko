import {useState} from 'react';
import {supabase} from '../lib/supabase';
import {reviewRpc} from '../lib/offlineReview.js';
export default function OfflineOwnerReview({enabled,user}){
 const [rows,setRows]=useState([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[selected,setSelected]=useState(null),[note,setNote]=useState(''),[evidence,setEvidence]=useState('');
 if(!enabled||user?.role!=='owner')return null;
 const load=async()=>{setRows(await reviewRpc(supabase,'keiko_offline_review_list',{}));setLoaded(true);};
 const run=async(fn)=>{if(busy)return;setBusy(true);setMsg('');try{await fn();}catch(e){setMsg(e.message);}finally{setBusy(false);}};
 const decide=decision=>void run(async()=>{
  if(!window.confirm(decision==='manual_resolved'?'Confirma que la operación ya fue conciliada fuera de esta cola y que la referencia corresponde a registros reales. Esta decisión NO registra un ingreso, gasto ni venta. Impide volver a ejecutar la operación original.':'Confirma que corregiste la causa del conflicto. Se reintentará el mismo registro, sin cambiar el importe.'))return;
  await reviewRpc(supabase,'keiko_offline_review_decide',{p_id:selected.request_id,p_decision:decision,p_note:note,p_evidence:evidence});
  setSelected(null);setNote('');setEvidence('');await load();setMsg('Decisión registrada con auditoría.');
 });
 return <section className="panel"><h2>Conciliación de operaciones sin conexión</h2>
 <p className="help">Casos recibidos de ambas sedes. La revisión manual no modifica los saldos. Primero concilia con registros reales; nunca vuelvas a cobrar solo porque una venta quedó pendiente.</p>
 <button type="button" className="btn muted" disabled={busy} onClick={()=>void run(load)}>Consultar conciliaciones</button>
 {loaded&&!rows.length&&<p>No hay casos enviados.</p>}
 {rows.map(row=><div className="list-line" key={row.request_id}><div><strong>{row.request?.operation||'Venta en efectivo'} · {row.branch_id}</strong><small>{row.request_id} · {row.created_at} · {row.effective_state}</small><p>{row.error_message}</p>{row.decision_note&&<p>{row.decision_note}</p>}{row.evidence&&<p>Referencia: {row.evidence}</p>}</div><button type="button" className="btn muted" onClick={()=>{setSelected(row);setNote('');setEvidence('');}}>Ver caso</button></div>)}
 {selected&&<section><h3>Operación {selected.request_id}</h3><p>Usuario original: {selected.actor_id}</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(selected.request,null,2)}</pre>
 {selected.effective_state==='open'&&<><label>Motivo de la decisión<textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={1000}/></label><label>Referencia del registro conciliado (obligatoria para cierre manual)<input value={evidence} onChange={e=>setEvidence(e.target.value)} maxLength={500}/></label><button type="button" className="btn muted" disabled={busy||note.trim().length<10} onClick={()=>decide('retry_allowed')}>Autorizar reintento original</button><button type="button" className="btn primary" disabled={busy||note.trim().length<10||evidence.trim().length<5} onClick={()=>decide('manual_resolved')}>Registrar conciliación manual</button></>}
 <button type="button" className="btn muted" onClick={()=>setSelected(null)}>Cerrar detalle</button></section>}
 {msg&&<p role="status">{msg}</p>}
 </section>;
}
