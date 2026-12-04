import {useMemo} from 'react';
import {useApp,orderTotal,money,moneyBs} from '../store';
import {Heading} from '../componentes/Comunes';
import logoKeiko from '../assets/keiko-logo.png';
const METODOS=['Pago móvil','Punto de venta','Transferencia','Efectivo Bs','Efectivo USD','Zelle','Zinli'];
export default function Reportes(){
 const {db,user}=useApp();
 const fx=user?.role==='owner'?(db.fxTrades||[]):[];
 const orders=db.orders.filter(o=>o.paidAt);
 const data=useMemo(()=>METODOS.map(name=>({name,value:orders.flatMap(o=>o.payments||[]).filter(p=>p.method===name).reduce((n,p)=>n+Number(p.amountUsd||0),0)})),[db.orders]);
 const max=Math.max(1,...data.map(d=>d.value));
 const saveCsv=()=>{const rows=[['Orden','Fecha','Sucursal','Estado','Total USD','Métodos'],...orders.map(o=>[o.id,o.paidAt,o.branchId,o.status,orderTotal(o).toFixed(2),(o.payments||[]).map(p=>p.method).join('+')])];const csv=rows.map(row=>row.map(value=>'"'+String(value??'').replace(/"/g,'""')+'"').join(';')).join('\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='sushi-keiko-ventas.csv';a.click();URL.revokeObjectURL(url);};
 return <><Heading title="Centro de reportes" subtitle="Totales y visualización para imprimir como PDF; detalle exportable a CSV compatible con Excel."/>
 <section className="panel"><div className="report-header"><img src={logoKeiko} alt="Logo Sushi Keiko"/><div><h2>Reporte de operaciones · Sushi Keiko</h2><p>Emitido: {new Date().toLocaleString('es-VE')}</p></div></div>
 <div className="stats-grid"><div className="panel"><strong>{money(orders.reduce((n,o)=>n+orderTotal(o),0))}</strong><p>Ventas cobradas</p></div><div className="panel"><strong>{orders.length}</strong><p>Órdenes cobradas</p></div><div className="panel"><strong>{db.stockMovements.length}</strong><p>Movimientos de inventario</p></div></div>
 <h3>Ventas por método de pago</h3>{data.map(r=><div key={r.name} className="report-bar-row"><span>{r.name}</span><div className="report-track"><div style={{width:(r.value/max*100)+'%'}}/></div><b>{money(r.value)}</b></div>)}
 <p className="help">El PDF se obtiene con Imprimir → Guardar como PDF. Estos datos corresponden únicamente al navegador de demostración, no a la nube.</p></section>
 <div className="row screen-only"><button className="btn primary" onClick={()=>window.print()}>Guardar reporte en PDF</button><button className="btn muted" onClick={saveCsv}>Exportar detalle para Excel</button></div>
 {user?.role==='owner'&&<section className="panel"><h2>Compra y venta de dólares</h2><p>Historial de operaciones liquidadas, por sucursal y contraparte. El saldo se concilia en caja.</p>
 <div className="stats-grid"><div className="panel"><strong>{money(fx.filter(t=>t.kind==='buy').reduce((n,t)=>n+Number(t.usd||0),0))}</strong><p>USD comprados</p></div><div className="panel"><strong>{money(fx.filter(t=>t.kind==='sell').reduce((n,t)=>n+Number(t.usd||0),0))}</strong><p>USD vendidos</p></div><div className="panel"><strong>{fx.length}</strong><p>Operaciones registradas</p></div></div>
 {fx.map(t=><div className="list-line" key={t.id}><div><strong>{t.kind==='buy'?'Compra':'Venta'} · {money(t.usd)}</strong><small>{t.person} · {t.branchId} · {new Date(t.at).toLocaleString('es-VE')}</small></div><span>{moneyBs(t.bs)} · Tasa {moneyBs(t.bsPerUsd)}</span></div>)}
 </section>}</>;
}
