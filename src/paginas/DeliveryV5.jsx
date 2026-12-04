import {useState} from 'react';
import {useApp,money} from '../store';
import {Heading} from '../componentes/Comunes';
const cents=x=>Math.round(Number(x)*100);
const fmt=(n,c='USD')=>c==='VES'?(Number(n||0)/100).toFixed(2)+' Bs':money(Number(n||0)/100);
const due=o=>Math.max(0,Number(o.cashUsdCents||0)-Number(o.receivedCents||0));
export default function DeliveryV5(){
 const {db,user,operate,cloudConfigured}=useApp(),branch=db.settings.activeBranchId||'central';
 const [draft,setDraft]=useState({}),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const drivers=(user.role==='owner'?db.users:db.deliveryDrivers||[]).filter(d=>d.active&&d.role==='delivery'&&d.branchId===branch);
 const legacy=new Set((db.trips||[]).flatMap(t=>t.orderIds||[]));
 const orders=(db.orders||[]).filter(o=>o.branchId===branch&&o.origin==='delivery'&&!legacy.has(o.id)&&(o.status==='ready'||o.driverId));
 const data=o=>draft[o.id]||{driverId:o.driverId||'',fee:String((o.driverFeeCents||0)/100),currency:o.driverCurrency||'VES',method:o.driverCurrency==='USD'?'Zelle':'Pago móvil'};
 const change=(o,patch)=>setDraft(s=>({...s,[o.id]:{...data(o),...patch}}));
 const can=p=>user.role==='owner'||(user.permissions||[]).includes(p);
 const run=async(action,o,payload)=>{if(busy)return;setBusy(true);try{await operate(action,{orderId:o.id,branchId:branch,...payload});setNotice('Operación registrada.');}catch(e){setNotice(e.message);}finally{setBusy(false);}};
 if(!cloudConfigured)return <p className="help">La gestión V5 requiere una base de datos de pruebas conectada.</p>;
 return <><Heading title="Delivery V5" subtitle="Asignación por pedido, tarifa del repartidor y liquidación"/>
 {!drivers.length&&<p className="help">Crea cuentas con rol Delivery en Usuarios para poder asignar pedidos.</p>}
 {orders.map(o=>{const d=data(o),assigned=!!o.driverId;return <section className="panel" key={o.id}><h2>#{o.id.slice(-6)} · {o.customer||'Cliente'}</h2><p>{o.address||'Sin dirección'} · {o.route==='extended'?'Ruta extendida':'Ruta habitual'} · Recargo al cliente: {fmt(o.customerFeeCents)}</p><p>{o.deliveryStatus||'Listo para asignar'}</p>
 {o.status==='ready'&&(!assigned||can('delivery_reassign'))&&<><label>Repartidor<select value={d.driverId} onChange={e=>change(o,{driverId:e.target.value})}><option value="">Selecciona repartidor</option>{drivers.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label><label>Tarifa por distancia<input type="number" min="0.01" step="0.01" value={d.fee} onChange={e=>change(o,{fee:e.target.value})}/></label><label>Moneda<select value={d.currency} onChange={e=>change(o,{currency:e.target.value})}><option value="VES">Bs</option><option value="USD">USD</option></select></label><button className="btn primary" disabled={busy||!d.driverId||Number(d.fee)<=0} onClick={()=>run(assigned?'delivery_reassign_v5':'delivery_assign_v5',o,{driverId:d.driverId,feeCents:cents(d.fee),currency:d.currency})}>{assigned?'Reasignar / actualizar tarifa':'Asignar pedido'}</button></>}
 {assigned&&<><div className="list-line"><span>Tarifa acordada</span><strong>{fmt(o.driverFeeCents,o.driverCurrency)}</strong></div><div className="list-line"><span>Divisas pendientes</span><strong>{fmt(due(o))}</strong></div>
 {o.deliveryStatus==='delivered'&&!o.settled&&due(o)===0&&can('delivery_settle')&&<><label>Método de liquidación<select value={d.method} onChange={e=>change(o,{method:e.target.value})}>{(o.driverCurrency==='USD'?['Efectivo USD','Zelle','Zinli']:['Efectivo Bs','Pago móvil','Transferencia','Punto de venta']).map(m=><option key={m}>{m}</option>)}</select></label><button className="btn primary" disabled={busy} onClick={()=>{if(window.confirm('Pagar '+fmt(o.driverFeeCents,o.driverCurrency)+' por esta carrera?'))run('delivery_settle_v5',o,{method:d.method});}}>Liquidar carrera</button></>}
 <p>{o.settled?'Pagado':due(o)>0?'Bloqueado hasta entregar divisas':o.deliveryStatus==='delivered'?'Disponible para liquidar':'En curso'}</p></>}</section>;})}
 {!orders.length&&<p className="help">No hay pedidos nuevos listos.</p>}{notice&&<p role="status" className="feedback">{notice}</p>}</>;
}
