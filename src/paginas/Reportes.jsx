import {useMemo,useState} from 'react';
import {useApp,orderTotal,money,moneyBs} from '../store';
import {Heading} from '../componentes/Comunes';
import logoKeiko from '../assets/keiko-logo.png';
const METODOS=['Pago móvil','Punto de venta','Transferencia','Efectivo Bs','Efectivo USD','Zelle','Zinli'];
export default function Reportes(){
 const {db,user}=useApp();
 
 const [selectedBranch,setBranch]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const report=user?.role==='owner'?db:db.reportData;
 const allBranches=user?.role==='owner'||report?.allBranches===true;
 const reportBranches=report?.branches||[];
 const branch=allBranches?selectedBranch:(db.settings.activeBranchId||'');
 const dateMatch=date=>{const day=String(date||'').slice(0,10);return (!from||day>=from)&&(!to||day<=to);};
 const match=(o,date)=>(!branch||(o.branchId||'central')===branch)&&dateMatch(date);
 const financial=user?.role==='owner'||report?.globalFinance===true;
 const fx=(report?.fxTrades||[]).filter(t=>match(t,t.at));
 const movements=(report?.stockMovements||[]).filter(m=>(!branch||m.branchId===branch)&&dateMatch(m.at));
 const orders=(report?.orders||[]).filter(o=>o.paidAt&&match(o,o.paidAt));
 const expenses=(report?.expenses||[]).filter(e=>dateMatch(e.at));
 const payroll=(report?.payroll||[]).filter(p=>dateMatch(p.at));
 const delivery=user?.role==='owner'?orders.filter(o=>o.origin==='delivery'&&o.driverId):(report?.delivery||[]).filter(o=>match(o,o.paidAt));
 const fmt=(c,cur)=>cur==='VES'?moneyBs(c/100):money(c/100);
 const data=useMemo(()=>METODOS.map(name=>({name,value:orders.flatMap(o=>o.payments||[]).filter(p=>p.method===name).reduce((n,p)=>n+Number(p.amountUsd||0),0)})),[report,branch,from,to]);
 const max=Math.max(1,...data.map(d=>d.value));
 const saveCsv=()=>{const rows=[['Orden','Fecha','Sucursal','Estado','Total USD','Métodos'],...orders.map(o=>[o.id,o.paidAt,o.branchId,o.status,orderTotal(o).toFixed(2),(o.payments||[]).map(p=>p.method).join('+')])];const csv=rows.map(row=>row.map(value=>'"'+String(value??'').replace(/"/g,'""')+'"').join(';')).join('\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='sushi-keiko-ventas-'+(branch||'consolidado')+'.csv';a.click();URL.revokeObjectURL(url);};
 return <><Heading title="Centro de reportes" subtitle="Totales y visualización para imprimir como PDF; detalle exportable a CSV compatible con Excel."/>
 {!report&&<p className="error">No se recibieron los datos autorizados del reporte. Actualiza la sesión; no interpretes los totales vacíos como ventas cero.</p>}
 <section className="panel"><div className="row"><label>Sucursal<select aria-label="Sucursal" value={branch} onChange={e=>setBranch(e.target.value)} disabled={!allBranches}>{allBranches&&<option value="">Consolidado · todas las sedes</option>}{reportBranches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Desde<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Hasta<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></div></section>
 <section className="panel"><div className="report-header"><img src={logoKeiko} alt="Logo Sushi Keiko"/><div><h2>Reporte de operaciones · Sushi Keiko</h2><p>{branch?reportBranches.find(b=>b.id===branch)?.name||branch:'Consolidado de sedes'} · {from||'Desde el inicio'} a {to||'Hoy'}</p><p>Emitido: {new Date().toLocaleString('es-VE')}</p></div></div>
 <div className="stats-grid"><div className="panel"><strong>{money(orders.reduce((n,o)=>n+orderTotal(o),0))}</strong><p>Ventas cobradas</p></div><div className="panel"><strong>{orders.length}</strong><p>Órdenes cobradas</p></div><div className="panel"><strong>{movements.length}</strong><p>{branch?'Movimientos originados en esta sede':'Movimientos del inventario compartido'}</p></div></div>
 <h3>Ventas por método de pago</h3>{data.map(r=><div key={r.name} className="report-bar-row"><span>{r.name}</span><div className="report-track"><div style={{width:(r.value/max*100)+'%'}}/></div><b>{money(r.value)}</b></div>)}
 <p className="help">El PDF se obtiene con Imprimir → Guardar como PDF. Los totales corresponden a la información y filtros visibles en esta sesión.</p></section>
 <div className="row screen-only"><button className="btn primary" disabled={!report} onClick={()=>window.print()}>Guardar reporte en PDF</button><button className="btn muted" disabled={!report} onClick={saveCsv}>Exportar detalle para Excel</button></div>
 {financial&&<><section className="panel"><h2>Gastos y cuentas por pagar compartidos</h2><p className="help">{branch?'Los gastos son comunes a todas las sedes y se contabilizan únicamente en el consolidado. No se imputan a esta sede.':'Registro único de gastos y deudas de todas las sedes, sin duplicación.'}</p>{!branch&&<div>{['USD','VES'].map(cur=><div key={cur} className="list-line"><span>{cur} · Gastos {fmt(expenses.filter(e=>e.currency===cur).reduce((n,e)=>n+e.total,0),cur)} · Pagado {fmt(expenses.filter(e=>e.currency===cur).reduce((n,e)=>n+e.paid,0),cur)}</span><strong>Deuda {fmt(expenses.filter(e=>e.currency===cur).reduce((n,e)=>n+e.balance,0),cur)}</strong></div>)}</div>}</section><section className="panel"><h2>Nómina compartida</h2>{branch?<p className="help">La nómina de empleados se contabiliza en el consolidado, sin asignarla a una sede.</p>:<div className="list-line"><span>{payroll.length} liquidaciones</span><strong>{moneyBs(payroll.reduce((n,p)=>n+Number(p.netBs||0),0))}</strong></div>}</section><section className="panel"><h2>Delivery y divisas pendientes</h2><div className="list-line"><span>USD por entregar</span><strong>{money(delivery.reduce((n,o)=>n+Math.max(0,Number(o.cashUsdCents||0)-Number(o.receivedCents||0)),0)/100)}</strong></div>{['USD','VES'].map(cur=><div className="list-line" key={cur}><span>{cur} · Carreras pagadas {fmt(delivery.filter(o=>o.driverCurrency===cur&&o.settled).reduce((n,o)=>n+Number(o.driverFeeCents||0),0),cur)}</span><strong>Pendientes {fmt(delivery.filter(o=>o.driverCurrency===cur&&!o.settled).reduce((n,o)=>n+Number(o.driverFeeCents||0),0),cur)}</strong></div>)}</section></>}
 {financial&&<section className="panel"><h2>Compra y venta de dólares</h2><p>Historial de operaciones liquidadas, con caja de origen. El saldo se concilia en caja.</p>
 <div className="stats-grid"><div className="panel"><strong>{money(fx.filter(t=>t.kind==='buy').reduce((n,t)=>n+Number(t.usd||0),0))}</strong><p>USD comprados</p></div><div className="panel"><strong>{money(fx.filter(t=>t.kind==='sell').reduce((n,t)=>n+Number(t.usd||0),0))}</strong><p>USD vendidos</p></div><div className="panel"><strong>{fx.length}</strong><p>Operaciones registradas</p></div></div>
 {fx.map(t=><div className="list-line" key={t.id}><div><strong>{t.kind==='buy'?'Compra':'Venta'} · {money(t.usd)}</strong><small>{t.person?t.person+' · ':''}{t.branchId} · {new Date(t.at).toLocaleString('es-VE')}</small></div><span>{moneyBs(t.bs)} · Tasa {moneyBs(t.bsPerUsd)}</span></div>)}
 </section>}</>;
}
