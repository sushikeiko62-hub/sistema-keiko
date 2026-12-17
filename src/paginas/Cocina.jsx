/**
 * Cola de cocina: preparar y marcar listo; cocina no entrega.
 * Las funciones están separadas y comentadas para poder modificarlas con facilidad.
 */
import { useApp } from '../store';
import { recetaComanda } from '../lib/comandasV510';
import { useState,useRef } from 'react';
import {serviceRows} from '../lib/servicioMesa';
import { Heading, statusLabel } from '../componentes/Comunes';
export default function Kitchen() {
    const { offline, db, setStatus,operate } = useApp();
    const [notice,setNotice] = useState(''),[busy,setBusy]=useState(false);
    const lock=useRef(false);
    const orders=serviceRows(db.orders).filter(o=>(o.branchId||'central')===(db.settings.activeBranchId||'central')&&(!o.batchId||o.status!=='pending'));
    const move = async (order,status) => {if(lock.current)return;lock.current=true;setBusy(true);try { const pending=offline?.enabled&&offline.state.status==='offline';if(order.batchId){if(pending)throw Error('Recupera la conexión para actualizar una tanda de mesa.');await operate('service_status',{orderId:order.orderId,batchId:order.batchId,status,branchId:db.settings.activeBranchId});}else if(pending)await offline.captureAction('order_status',{orderId:order.id,status,branchId:db.settings.activeBranchId});else await setStatus(order.id,status); setNotice(pending?'Cambio guardado localmente; aún no comunicado a la otra pantalla.':'Estado registrado.'); } catch(e){setNotice(e.message);}finally{lock.current=false;setBusy(false);} };
    const stages = ['pending', 'approved', 'preparing', 'ready'];
    return <>
    <Heading title="Pantalla de cocina" subtitle="La cocina marca «Listo»; la cajera-mesera confirma «Entregado» desde Ventas."/>
    {notice && <p className="feedback" role="status">{notice}</p>}
    <div className="kitchen-grid">
      {stages.map(stage => <section className="kanban" key={stage}>
        <div className="kanban-title">
          <span className={'status-dot ' + stage}/>
          <h2>
            {statusLabel(stage)}
          </h2>
          <b>
            {orders.filter(o => o.status === stage).length}
          </b>
        </div>
        {orders.filter(o => o.status === stage).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(o => <div key={o.id} className="kitchen-order">
          <div className="order-top">
            <strong>
              {o.tableId ? db.tables.find(t => t.id === o.tableId)?.name : o.origin === 'delivery' ? 'Delivery' : 'Mostrador'}
            </strong>
            <small>
              #
              {(o.orderId||o.id).slice(-6)}
            </small>
          </div>
          {o.batchId&&<small> · Tanda #{o.batchId.slice(-6)} · Consumo abierto</small>}
          <small>
            {new Date(o.createdAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}
          </small>
          <ul>
            {o.items.map((i,k) => <li key={k}>
              {i.qty} ×
              {i.name}
              {i.note&&<p><strong>Nota: {i.note}</strong></p>}
              <details><summary>Ingredientes del roll</summary>{(()=>{const r=recetaComanda(i,db.products,db.ingredients);return <>{!r.historical&&<small>Receta actual, no histórica.</small>}{r.rows.map((x,n)=><div key={n}>{x.name}: {Number(x.quantity)*Number(i.qty)} {x.unit}</div>)}{!r.rows.length&&<p>Sin receta disponible.</p>}</>})()}</details>
            </li>)}
          </ul>
          {stage === 'pending' ? <p className="help">Solo referencia; no preparar hasta el pago.</p> : stage === 'approved' ? <button className="btn primary full" disabled={busy} onClick={() => move(o, 'preparing')}>Iniciar preparación</button> : stage === 'preparing' ? <button className="btn primary full" disabled={busy} onClick={() => move(o, 'ready')}>Marcar como listo</button> : <p className="help">Listo para recoger. La cajera-mesera recibió el aviso y confirmará la entrega.</p>}
        </div>)}
        {!orders.some(o => o.status === stage) && <div className="empty small">Sin pedidos</div>}
      </section>)}
    </div>
  </>;
}
