/**
 * Monitor simplificado de mesa, orden y estado.
 * Las funciones están separadas y comentadas para poder modificarlas con facilidad.
 */
import { useApp } from '../store';
import {serviceRows} from '../lib/servicioMesa';
import { Heading } from '../componentes/Comunes';
export default function OrderPreview() {
    const { db } = useApp();
    const active = serviceRows(db.orders).filter(o => ['approved', 'preparing', 'ready'].includes(o.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return <>
    <Heading title="Vista de pedidos" subtitle="Pantalla simplificada: solo mesa, orden y estado. Los pedidos entregados desaparecen automáticamente."/>
    <section className="panel preview-board" aria-live="polite">
      <div className="panel-header">
        <h2>Órdenes activas</h2>
        <span className="badge badge-approved">
          {active.length} visibles
        </span>
      </div>
      {active.length === 0 ? <div className="preview-empty">No hay órdenes en proceso. Las tandas enviadas a cocina aparecerán aquí.</div> : <div className="preview-grid">
        {active.map(o => <article className={'preview-tile ' + (o.status === 'ready' ? 'preview-ready' : 'preview-progress')} key={o.id}>
          <div className="preview-location">
            {o.tableId ? db.tables.find(t => t.id === o.tableId)?.name || 'Mesa' : o.origin === 'delivery' ? 'Delivery' : 'Mostrador'}
          </div>
          <div className="preview-number">
            Orden #
            {(o.orderId||o.id).slice(-6).toUpperCase()}
          </div>
          <div className="preview-status">
            {o.status === 'ready' ? '✓ LISTO' : '◷ EN PROCESO'}
          </div>
        </article>)}
      </div>}
    </section>
    <p className="help">No se muestran productos, precios ni datos personales. Cocina marca «Listo» y únicamente la cajera-mesera confirma «Entregado» desde Ventas. Esta vista se actualiza con el estado guardado en este navegador; para pantallas en distintos dispositivos se requerirá sincronización por servidor.</p>
  </>;
}
