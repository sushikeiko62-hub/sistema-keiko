import {useEffect,useRef,useState} from 'react';
import {useApp,money} from '../store';
import {Heading} from '../componentes/Comunes';
const fee=o=>o.driverCurrency==='VES'?(Number(o.driverFeeCents||0)/100).toFixed(2)+' Bs':money(Number(o.driverFeeCents||0)/100);
const due=o=>Math.max(0,Number(o.cashUsdCents||0)-Number(o.receivedCents||0));
const states={assigned:'Asignado',on_way:'En camino',delivered:'Entregado'};
const phone=o=>String(o.phone||'').replace(/[^0-9]/g,'');
export default function MisDelivery(){
 const {offline,db,user,operate,cloudConfigured}=useApp();const [notice,setNotice]=useState(''),[busy,setBusy]=useState(null);const seen=useRef(new Set());
 const orders=(db.orders||[]).filter(o=>o.driverId===user?.id&&o.branchId===db.settings.activeBranchId&&o.origin==='delivery');
 useEffect(()=>{const fresh=orders.filter(o=>o.deliveryStatus==='assigned'&&!seen.current.has(o.id));fresh.forEach(o=>seen.current.add(o.id));if(fresh.length)setNotice('Tienes '+fresh.length+' pedido(s) asignado(s).');},[db.orders,user?.id]);
 if(!cloudConfigured||user?.role!=='delivery'||!user.active)return <p className="error">Acceso exclusivo del repartidor.</p>;
 const change=async(o,status)=>{if(busy)return;setBusy(o.id);try{const payload={orderId:o.id,status,branchId:o.branchId};const pending=offline?.enabled&&offline.state.status==='offline';if(pending)await offline.captureAction('delivery_status_v5',payload);else await operate('delivery_status_v5',payload);setNotice(pending?'Estado guardado en este equipo; pendiente de sincronización.':'Estado actualizado.');}catch(e){setNotice(e.message);}finally{setBusy(null);}};
 return <><Heading title="Mis pedidos asignados" subtitle="Tus entregas, tarifas y liquidaciones"/>
 {orders.length===0&&<p className="help">No tienes pedidos asignados.</p>}
 {orders.map(o=><section key={o.id} className="panel"><h2>Pedido #{o.id.slice(-6)} · {states[o.deliveryStatus]||o.deliveryStatus}</h2><p>{o.customer||'Cliente'} · {o.address||'Dirección pendiente'}</p>{phone(o)&&<a className="btn muted" href={'https://wa.me/'+phone(o)} target="_blank" rel="noopener noreferrer">WhatsApp {o.phone}</a>}
 <p>{(o.items||[]).map(i=>i.qty+' × '+i.name).join(' · ')}</p><div className="list-line"><span>Tarifa de tu carrera</span><strong>{fee(o)}</strong></div><div className="list-line"><span>Dólares pendientes de entregar</span><strong>{money(due(o)/100)}</strong></div><p>{o.settled?'Carrera pagada':o.deliveryStatus==='delivered'&&due(o)===0?'Disponible para liquidación':due(o)>0?'Pago bloqueado hasta entregar dólares':'Pendiente de completar entrega'}</p>
 {o.deliveryStatus==='assigned'&&<button className="btn muted" disabled={!!busy} onClick={()=>change(o,'on_way')}>En camino</button>}
 {['assigned','on_way'].includes(o.deliveryStatus)&&<button className="btn primary" disabled={!!busy} onClick={()=>change(o,'delivered')}>Confirmar entrega</button>}</section>)}
 {notice&&<p className="feedback" role="status">{notice}</p>}</>;
}
