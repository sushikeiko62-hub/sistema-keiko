/**
 * Panel principal del dueño: métricas, caja, stock bajo y resumen general.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, BellRing, CircleDollarSign, ClipboardList, Package, QrCode, ScrollText, Wallet } from 'lucide-react';
import { money, orderTotal, useApp } from '../store';
import { Heading, Stat, Badge, Empty } from '../componentes/Comunes';

export default function Dashboard() {
  const { db, activeSession } = useApp();
  const paid = db.orders.filter(o => !!o.paidAt);
  const total = paid.reduce((s, o) => s + orderTotal(o), 0);
  const recipeCosts = paid.reduce((s, o) => s + Number(o.estimatedRecipeCostUsd || 0), 0);
  const pending = db.orders.filter(o => o.status === 'pending').length;
  const lowStock = db.ingredients.filter(i => i.stock <= i.min);

  return (
    <>
      <Heading title="Panel principal" subtitle="Una vista general de tu restaurante, en tiempo real." />
      <div className="stats-grid">
        <Stat label="Ventas registradas" value={money(total)} icon={CircleDollarSign} detail={`${paid.length} pedidos pagados`} />
        <Stat label="Pedidos pendientes" value={String(pending)} icon={ClipboardList} detail="Esperando confirmación de caja" />
        <Stat label="Mesas activas" value={String(db.tables.filter(t => t.active).length)} icon={QrCode} detail="QR individuales" />
        <Stat label="Estado de caja" value={activeSession ? 'Abierta' : 'Cerrada'} icon={Wallet} detail="Turno actual" />
      </div>

      <div className="three-cols">
        <section className="panel">
          <div className="panel-header">
            <h2>Pedidos recientes</h2>
            <Link to="/ventas" className="text-link">Ver ventas <ArrowRight size={14} /></Link>
          </div>
          {db.orders.length === 0 ? <Empty text="Aún no hay pedidos." /> : db.orders.slice(0, 7).map(o => (
            <div className="list-line" key={o.id}>
              <div>
                <strong>#{o.id.slice(-6).toUpperCase()}</strong>
                <small>{o.tableId ? db.tables.find(t => t.id === o.tableId)?.name : o.origin === 'delivery' ? 'Delivery' : 'Mostrador'}</small>
              </div>
              <Badge status={o.status} />
              <strong>{money(orderTotal(o))}</strong>
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Alertas de stock</h2>
            <BellRing size={18} />
          </div>
          {lowStock.length === 0 ? <Empty text="Todos los ingredientes están por encima del mínimo." /> : lowStock.map(i => (
            <div className="list-line" key={i.id}>
              <div>
                <strong>{i.name}</strong>
                <small>Mínimo: {i.min} {i.unit}</small>
              </div>
              <span className="badge badge-pending">{i.stock} {i.unit}</span>
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Recetas y costos</h2>
            <ScrollText size={18} />
          </div>
          <div className="list-line">
            <span>Productos con receta cargada</span>
            <strong>{db.products.filter(p => (p.recipe || []).length > 0).length}</strong>
          </div>
          <div className="list-line">
            <span>Ingredientes configurados</span>
            <strong>{db.ingredients.length}</strong>
          </div>
          <div className="list-line">
            <span>Costo estimado de ingredientes vendidos</span>
            <strong>{money(recipeCosts)}</strong>
          </div>
          <div className="section-foot">
            Define costos por ingrediente desde la pantalla <b>Recetas</b> para estimar el costo de cada plato.
          </div>
        </section>
      </div>
    </>
  );
}
