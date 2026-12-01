import {useMemo,useState} from 'react';
import {useApp,orderTotal,money} from '../store';
import {Heading} from '../componentes/Comunes';
const METODOS=['Pago móvil','Punto de venta','Transferencia','Efectivo Bs','Efectivo USD','Zelle'];
export default function Reportes(){
 const {db}=useApp(),[branch,setBranch]=useState('all'),[start,setStart]=useState(''),[end,setEnd]=useState('');
 const orders=useMemo(()=>db.orders.filter(o=>o.paidAt&&(branch==='all'||(o.branchId||'central')===branch)&&(!start||o.paidAt.slice(0,10)>=start)&&(!end||o.paidAt.slice(0,10)<=end)),[db.orders,branch,start,end]);
 const data=METODOS.map(name=>({name,value:orders.flatMap(o=>o.payments||[]).filter(p=>p.method===name).reduce((n,p)=>n+Number(p.amountUsd||0),0)}));
 const max=Math.max(1,...data.map(d=>d.value));
 const saveCsv=()=>{const rows=[['Orden','Fecha','Sucursal','Estado','Total USD','Métodos'],...orders.map(o=>[o.id,o.paidAt,o.branchId,o.status,orderTotal(o).toFixed(2),(o.payments||[]).map(p=>p.method).join('+')])];const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='sushi-keiko-reporte.csv';a.click();URL.revokeObjectURL(url);};
 return <><Heading title="Reportes generales" subtitle="Un solo panel para consultar cada sucursal o el negocio completo."/>
 <section className="panel"><div className="toolbar"><label>Sucursal<select value={branch} onChange={e=>setBranch(e.target.value)}><option value="all">Todas las sucursales (consolidado)</option>{db.branches.map(b=><option value={b.id} key={b.id}>{b.id==='central'?'Sucursal Principal':b.name}</option>)}</select></label><label>Desde<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Hasta<input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
 <div className="stats-grid"><div className="panel"><strong>{money(orders.reduce((n,o)=>n+orderTotal(o),0))}</strong><p>Ventas cobradas</p></div><div className="panel"><strong>{orders.length}</strong><p>Órdenes cobradas</p></div><div className="panel"><strong>{new Set(orders.map(o=>o.branchId||'central')).size}</strong><p>Sucursales con ventas</p></div></div>
 <h3>Ventas por método de pago</h3>{data.map(r=><div className="report-bar-row" key={r.name}><span>{r.name}</span><div className="report-track"><div style={{width:(r.value/max*100)+'%'}}/></div><b>{money(r.value)}</b></div>)}
 <p className="help">Datos disponibles en este navegador; la sincronización real entre equipos requiere conectar Supabase.</p></section>
 <div className="row screen-only"><button className="btn primary" onClick={()=>window.print()}>Imprimir / Guardar PDF</button><button className="btn muted" onClick={saveCsv}>Exportar CSV para Excel</button></div></>;
}
