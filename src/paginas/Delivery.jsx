/** Gestión inicial de repartidores: asignación manual de varias órdenes a un viaje. */
import {useState} from 'react';
import {ArrowRight, Truck} from 'lucide-react';
import {useApp,uid,moneyBs} from '../store';
import {Heading} from '../componentes/Comunes';
import DeliveryV5 from './DeliveryV5';
export default function DeliveryAdmin(){
 const {db,user,update,cloudConfigured,operate}=useApp();
 const branchId=db.settings.activeBranchId||'central';
 const [driverId,setDriverId]=useState('');
 const [selected,setSelected]=useState([]);
 const [extraTitle,setExtraTitle]=useState('');
 const [extraFee,setExtraFee]=useState('');
 const [notice,setNotice]=useState('');
 const drivers=db.employees.filter(e=>e.active&&e.branchId===branchId);
 const occupied=new Set(db.trips.flatMap(t=>t.orderIds||[]));
 const deliveries=[]; // Nuevos pedidos se asignan exclusivamente por Delivery V5.
 const assign=async ()=>{
  if(!driverId||!selected.length)return;
  if(cloudConfigured){ try{await operate('assign_trip',{driverId,orderIds:selected,branchId});setSelected([]);setNotice('Viaje asignado en la nube.');}catch(e){setNotice(e.message);}return;}
  update(s=>{s.trips.unshift({id:uid(),branchId,driverId,orderIds:selected,createdAt:new Date().toISOString(),assignedBy:user.id,status:'assigned'});return s;});
  setSelected([]);setNotice('Viaje asignado y registrado.');
 };
 return <><DeliveryV5/><Heading title="Historial de viajes anteriores" subtitle="Asignación manual de varios pedidos por viaje y registro de carreras adicionales."/>
 <div className="two-cols"><section className="panel"><Truck size={30} className="accent"/><h2>Enlace para clientes</h2><p className="muted-text">Carta pública para pedidos a domicilio mediante WhatsApp.</p>
 <a href="/delivery/pedir" target="_blank" rel="noreferrer" className="btn primary">Ver menú de delivery <ArrowRight size={16}/></a>
 <p className="help">WhatsApp: {db.settings.whatsapp||'Pendiente de definir en Configuraciones'}</p>
 <p className="help">En la V3 el enlace genera un mensaje, pero no crea automáticamente una comanda al recibirlo. Requiere integración con el servicio de mensajería.</p></section>
 <section className="panel"><h2>Asignar repartidor</h2>
 <label>Repartidor<select value={driverId} onChange={e=>setDriverId(e.target.value)}><option value="">Selecciona un empleado</option>{drivers.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
 <p className="help">Selecciona todas las comandas que viajarán juntas.</p>
 {deliveries.length?deliveries.map(o=><label className="permission-check" key={o.id}><input type="checkbox" checked={selected.includes(o.id)} onChange={e=>setSelected(v=>e.target.checked?[...v,o.id]:v.filter(id=>id!==o.id))}/> #{o.id.slice(-6)} · {o.customer||'Cliente'} · {o.address||'Sin dirección'}</label>):<p className="help">No hay pedidos de delivery listos para asignar.</p>}
 <button className="btn primary full" disabled={!driverId||!selected.length} onClick={assign}>Crear viaje</button></section></div>
 <section className="panel"><h2>Viajes registrados</h2>
 {db.trips.filter(t=>t.branchId===branchId).map(t=><div className="list-line" key={t.id}><div><strong>{db.employees.find(e=>e.id===t.driverId)?.name||'Repartidor'}</strong><small>{t.orderIds.length} pedido(s) · {new Date(t.createdAt).toLocaleString('es-VE')} · {t.status}</small></div>
 <button className="btn muted" disabled={t.status==='delivered'} onClick={async ()=>{if(cloudConfigured){try{await operate('trip_delivered',{tripId:t.id,branchId});setNotice('Entrega confirmada.');}catch(e){setNotice(e.message);}return;}update(s=>{s.trips.find(x=>x.id===t.id).status='delivered';return s;});}}>Marcar entregado</button></div>)}
 </section>
 <section className="panel narrow"><h2>Carrera adicional</h2><label>Descripción<input value={extraTitle} onChange={e=>setExtraTitle(e.target.value)}/></label><label>Tarifa fija definida (Bs)<input type="number" min="0" value={extraFee} onChange={e=>setExtraFee(e.target.value)}/></label>
 <label>Repartidor<select value={driverId} onChange={e=>setDriverId(e.target.value)}><option value="">Seleccionar</option>{drivers.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select></label>
 <button className="btn muted" disabled={!driverId||!extraTitle.trim()||Number(extraFee)<=0} onClick={async ()=>{
  if(cloudConfigured){try{await operate('extra_trip',{driverId,description:extraTitle,feeBs:Number(extraFee),branchId});setExtraTitle('');setExtraFee('');setNotice('Carrera registrada en la nube.');}catch(e){setNotice(e.message);}return;}
  update(s=>{s.extraTrips ||= [];s.extraTrips.unshift({id:uid(),at:new Date().toISOString(),driverId,branchId,description:extraTitle,feeBs:Number(extraFee),by:user.id});return s;});setExtraTitle('');setExtraFee('');setNotice('Carrera adicional registrada.');
 }}>Registrar carrera adicional</button>
 {(db.extraTrips||[]).filter(t=>t.branchId===branchId).map(t=><div className="list-line" key={t.id}><span>{t.description}</span><b>{moneyBs(t.feeBs)}</b></div>)}
 </section>{notice&&<p className="feedback">{notice}</p>}
 <p className="help">En producción, los estados y liquidaciones estarán sujetos a permisos, auditoría y transacciones de la base de datos.</p></>;
}
