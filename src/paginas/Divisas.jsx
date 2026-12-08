/** Compra y venta de dólares: solo operaciones liquidadas en caja, sin préstamos. */
import {redondearBs} from '../lib/redondeoBs';
import {useRef,useState} from 'react';
import {balanceTurno,validarDivisas,resultadoDivisas} from '../lib/finance';
import {Heading,Empty} from '../componentes/Comunes';
import {moneyBs,money,useApp} from '../store';
import {supabase} from '../lib/supabase';

export default function Divisas(){
 const {db,user,jornada,cloudConfigured,refreshCloud}=useApp();
 const allowed=!!user && (user.role==='owner' || user.permissions?.includes('divisas'));
 const [kind,setKind]=useState('buy'),[usd,setUsd]=useState(''),[rate,setRate]=useState(''),[person,setPerson]=useState('');
 const [inputMode,setInputMode]=useState('usd'),[bsInput,setBsInput]=useState('');
 const derivedUsd=inputMode==='bs'?(Number(rate)>0&&Number(bsInput)>0?Math.round(Number(bsInput)/Number(rate)*100)/100:NaN):usd;
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [latest,setLatest]=useState(null);
 const pendingRequest=useRef(null); // Mantener el ID si falla la red y se reintenta la misma operación.
 const global=jornada?.mode==='admin';
 const [cashBranch,setCashBranch]=useState('');
 const branchId=global?cashBranch:db.settings.activeBranchId;
 const cashRows=cloudConfigured?(db.fxCash||[]):db.sessions.filter(s=>!s.closedAt).map(s=>({sessionId:s.id,branchId:s.branchId,...balanceTurno(s,db.orders,s.branchId)}));
 const cash=cashRows.find(s=>s.branchId===branchId);
 const activeSession=cash?{id:cash.sessionId}:null;
 const fxResult=resultadoDivisas(db.fxTrades||[]);
 const available=cash?{bs:Number(cash.bs),usd:Number(cash.usd)}:{bs:0,usd:0};
 const validation=validarDivisas({kind,usd:derivedUsd,rate,person},available);
 const amountUsd=Number(derivedUsd),effectiveRate=Number(rate),amountBs=validation.bs||0;
 const valid=validation.ok||validation.reason==='Saldo insuficiente';
 const enough=validation.ok;
 const submit=async()=>{
   if(!cloudConfigured||!activeSession||!valid||!enough||busy||!allowed)return;
   setBusy(true);setMessage('');
   try {
     const signature=JSON.stringify([kind,branchId,activeSession.id,amountUsd,effectiveRate,person.trim()]);
     if(pendingRequest.current?.signature!==signature) pendingRequest.current={signature,id:crypto.randomUUID()};
     const {data,error}=await supabase.rpc('keiko_fx_trade',{
       p_request_id:pendingRequest.current.id,p_kind:kind,p_branch:branchId,p_session_id:activeSession.id,
       p_usd:amountUsd,p_bs_per_usd:effectiveRate,p_person:person.trim()
     });
     if(error)throw error;
     setLatest(data);await refreshCloud();setUsd('');setBsInput('');setRate('');setPerson('');pendingRequest.current=null;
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
  {global&&<label>Caja de origen de la operación<select value={cashBranch} onChange={e=>{setCashBranch(e.target.value);pendingRequest.current=null;}}><option value="">Selecciona una caja abierta</option>{db.branches.filter(b=>b.active).map(b=><option key={b.id} value={b.id}>{b.name}{cashRows.some(s=>s.branchId===b.id)?' · Caja abierta':' · Caja cerrada'}</option>)}</select></label>}{!activeSession&&<p className="help">Para comprar o vender efectivo, identifica una caja abierta. El historial consolidado no requiere elegir sede.</p>}
  <div className="stats-grid">
   <div className="panel"><small>Bolívares disponibles en caja</small><h2>{moneyBs(available.bs)}</h2></div>
   <div className="panel"><small>Dólares disponibles en caja</small><h2>{money(available.usd)}</h2></div>
  </div>
  <label>Tipo de operación<select value={kind} onChange={e=>setKind(e.target.value)}><option value="buy">Comprar dólares</option><option value="sell">Vender dólares</option></select></label>
  <label>Persona / contraparte<input value={person} onChange={e=>setPerson(e.target.value)} maxLength={150} placeholder="Nombre"/></label>
  <div className="row"><button className={'btn '+(inputMode==='usd'?'primary':'muted')} onClick={()=>setInputMode('usd')}>Operación por dólares</button><button className={'btn '+(inputMode==='bs'?'primary':'muted')} onClick={()=>setInputMode('bs')}>Operación por bolívares</button></div>{inputMode==='usd'?<label>Cantidad de dólares<input type="number" min="0.01" step="0.01" value={usd} onChange={e=>setUsd(e.target.value)}/></label>:<label>Monto en bolívares<input type="number" min="0.01" step="0.01" value={bsInput} onChange={e=>setBsInput(e.target.value)}/></label>}
  <label>Tasa efectiva Bs por 1 USD<input type="number" min="0.0001" step="0.0001" value={rate} onChange={e=>setRate(e.target.value)}/></label>
  {inputMode==='bs'&&<><p>Divisas calculadas: <strong>{Number.isFinite(amountUsd)?money(amountUsd):'—'}</strong></p>{Number(bsInput)>0&&Number(rate)>0&&redondearBs(bsInput)!==amountBs&&<p className="help">El importe final en Bs se ajusta por centavos de USD y redondeo; confirma el importe efectivo mostrado abajo.</p>}</>}
  <p><strong>Bolívares de la operación: {Number.isFinite(amountBs)?moneyBs(amountBs):'—'}</strong></p>
  {valid&&!enough&&<p className="error">El saldo disponible es insuficiente.</p>}
  <button className="btn primary" disabled={!cloudConfigured||!activeSession||!valid||!enough||busy} onClick={submit}>{busy?'Registrando...':kind==='buy'?'Registrar compra':'Registrar venta'}</button>
  {message&&<p className="feedback" role="status">{message}</p>}
  {latest&&<p className="help">Última operación: {latest.kind==='buy'?'Compra':'Venta'} · {money(latest.usd)} · {moneyBs(latest.bs)}.</p>}
 </section>
 <section className="panel"><h2>Ganancias y pérdidas estimadas</h2><p className="help">Se comparan ventas con las primeras compras de dólares registradas en la misma sede (FIFO). Los USD sin costo de compra registrado no generan una ganancia ficticia.</p><div className="list-line"><span>Ganancia</span><strong>{moneyBs(fxResult.profitBs)} · {money(fxResult.profitUsd)}</strong></div><div className="list-line"><span>Pérdida</span><strong>{moneyBs(fxResult.lossBs)} · {money(fxResult.lossUsd)}</strong></div><div className="list-line"><span>USD vendidos sin costo identificado</span><strong>{money(fxResult.unmatchedUsd)}</strong></div></section>
 <section className="panel"><h2>Historial de operaciones {global?'consolidado':''}</h2>
  {(db.fxTrades||[]).length ? (db.fxTrades||[]).map(t=><div className="list-line" key={t.id}><div><strong>{t.kind==='buy'?'Compra':'Venta'} · {money(t.usd)}</strong><small>{t.person} · {new Date(t.at).toLocaleString('es-VE')} · {t.branchId}</small></div><strong>{moneyBs(t.bs)}</strong></div>) : <Empty text="Todavía no hay operaciones visibles para este usuario."/>}
 </section>
 </>;
}
