/** Compra y venta de dólares: solo operaciones liquidadas en caja, sin préstamos. */
import {useMemo,useState} from 'react';
import {Heading,Empty} from '../componentes/Comunes';
import {moneyBs,money,useApp} from '../store';
import {supabase} from '../lib/supabase';

export default function Divisas(){
 const {db,user,activeSession,cloudConfigured,refreshCloud}=useApp();
 const allowed=!!user && (user.role==='owner' || user.permissions?.includes('divisas'));
 const [kind,setKind]=useState('buy'),[usd,setUsd]=useState(''),[rate,setRate]=useState(''),[person,setPerson]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [latest,setLatest]=useState(null);
 const branchId=db.settings.activeBranchId||'central';
 const available=useMemo(()=>{
   if(!activeSession)return {bs:0,usd:0};
   const orders=db.orders.filter(o=>o.paidAt&&o.paidAt>=activeSession.openedAt&&o.branchId===branchId);
   const paid=orders.flatMap(o=>o.payments||[]);
   const movements=activeSession.movements||[];
   const delta=c=>movements.filter(m=>m.currency===c).reduce((s,m)=>s+(m.type==='in'?1:-1)*Number(m.amount||0),0);
   return {bs:Number(activeSession.openingBs||0)+paid.reduce((s,p)=>s+Number(p.cashImpactBs||0),0)+delta('Bs'),
   usd:Number(activeSession.openingUsd||0)+paid.reduce((s,p)=>s+Number(p.cashImpactUsd||0),0)+delta('USD')};
 },[db.orders,activeSession,branchId]);
 const amountUsd=Number(usd),effectiveRate=Number(rate),amountBs=Math.round(amountUsd*effectiveRate*100)/100;
 const valid=Number.isFinite(amountUsd)&&amountUsd>0&&Math.round(amountUsd*100)/100===amountUsd&&Number.isFinite(effectiveRate)&&effectiveRate>0&&person.trim().length>=2;
 const enough=kind==='buy'?amountBs<=available.bs+0.001:amountUsd<=available.usd+0.001;
 const submit=async()=>{
   if(!cloudConfigured||!activeSession||!valid||!enough||busy||!allowed)return;
   setBusy(true);setMessage('');
   try {
     const {data,error}=await supabase.rpc('keiko_fx_trade',{
       p_request_id:crypto.randomUUID(),p_kind:kind,p_branch:branchId,p_session_id:activeSession.id,
       p_usd:amountUsd,p_bs_per_usd:effectiveRate,p_person:person.trim()
     });
     if(error)throw error;
     setLatest(data);await refreshCloud();setUsd('');setRate('');setPerson('');
     setMessage('Operación registrada y aplicada a los saldos de caja.');
   }catch(e){setMessage('Operación rechazada: '+e.message);}
   finally{setBusy(false);}
 };
 if(!allowed)return <section className="panel"><h2>Acceso restringido</h2><p>Solo el dueño y personas autorizadas pueden operar con divisas.</p></section>;
 return <>
 <Heading title="Compra y venta de dólares" subtitle="Operaciones de efectivo realmente disponible en caja; cada transacción conserva su propia tasa Bs/USD."/>
 <section className="panel">
  <p className="help">La tasa propia de la operación Bs/USD es independiente de la tasa euro BCV usada para cobrar ventas del restaurante. No se permiten préstamos ni operaciones a crédito.</p>
  {!cloudConfigured&&<p className="error">Este módulo requiere Supabase para guardar una transacción verificada.</p>}
  {!activeSession&&<p className="error">Abre caja en la sucursal antes de registrar compra o venta.</p>}
  <div className="stats-grid">
   <div className="panel"><small>Bolívares disponibles en caja</small><h2>{moneyBs(available.bs)}</h2></div>
   <div className="panel"><small>Dólares disponibles en caja</small><h2>{money(available.usd)}</h2></div>
  </div>
  <label>Tipo de operación<select value={kind} onChange={e=>setKind(e.target.value)}><option value="buy">Comprar dólares</option><option value="sell">Vender dólares</option></select></label>
  <label>Persona / contraparte<input value={person} onChange={e=>setPerson(e.target.value)} maxLength={150} placeholder="Nombre"/></label>
  <label>Cantidad de dólares<input type="number" min="0.01" step="0.01" value={usd} onChange={e=>setUsd(e.target.value)}/></label>
  <label>Tasa efectiva Bs por 1 USD<input type="number" min="0.0001" step="0.0001" value={rate} onChange={e=>setRate(e.target.value)}/></label>
  <p><strong>Bolívares de la operación: {Number.isFinite(amountBs)?moneyBs(amountBs):'—'}</strong></p>
  {valid&&!enough&&<p className="error">El saldo disponible es insuficiente.</p>}
  <button className="btn primary" disabled={!cloudConfigured||!activeSession||!valid||!enough||busy} onClick={submit}>{busy?'Registrando...':kind==='buy'?'Registrar compra':'Registrar venta'}</button>
  {message&&<p className="feedback" role="status">{message}</p>}
  {latest&&<p className="help">Última operación: {latest.kind==='buy'?'Compra':'Venta'} · {money(latest.usd)} · {moneyBs(latest.bs)}.</p>}
 </section>
 <section className="panel"><h2>Historial de operaciones</h2>
  {(db.fxTrades||[]).length ? (db.fxTrades||[]).map(t=><div className="list-line" key={t.id}><div><strong>{t.kind==='buy'?'Compra':'Venta'} · {money(t.usd)}</strong><small>{t.person} · {new Date(t.at).toLocaleString('es-VE')} · {t.branchId}</small></div><strong>{moneyBs(t.bs)}</strong></div>) : <Empty text="Todavía no hay operaciones visibles para este usuario."/>}
 </section>
 </>;
}
