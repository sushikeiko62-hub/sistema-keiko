/**
 * VISTA PREVIA PÚBLICA DE PEDIDOS.
 * Se abre en una pestaña aparte y lee los datos guardados en localStorage.
 */
import { useEffect, useMemo, useState } from 'react';
import { KEY } from '../store';
import { supabase, cloudConfigured } from '../lib/supabase';
import logoKeiko from '../assets/keiko-logo.png';

function loadData() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export default function PublicOrderPreview() {
  const [db, setDb] = useState(() => cloudConfigured ? {orders:[],tables:[]} : loadData());

  useEffect(() => {
    const refresh = async () => {
      if (!cloudConfigured) { setDb(loadData()); return; }
      try {
        // La pantalla de seguimiento necesita solo mesas y pedidos, no las
        // imagenes del catalogo (~1.8 MB en cada consulta).
        const {data: board, error} = await supabase.from('keiko_public_board')
          .select('orders,tables').eq('id','primary').maybeSingle();
        if (error) throw error;
        if (!board) throw Error('Sin tablero publico disponible.');
        setDb({ orders: board.orders || [], tables: board.tables || [] });
      } catch (error) { console.error('Vista de pedidos: sin conexión a la nube', error); }
    };
    refresh();
    window.addEventListener('storage', refresh);
    const timer = setInterval(refresh, cloudConfigured ? 3500 : 1200);
    return () => {
      window.removeEventListener('storage', refresh);
      clearInterval(timer);
    };
  }, []);

  const visible = useMemo(() => (db.orders || []).filter(o => ['approved', 'preparing', 'ready'].includes(o.status)), [db]);

  return (
    <section className="preview-page public-preview-page">
      <div className="preview-topbar">
        <div className="preview-brand-heading">
          <img className="preview-logo" src={logoKeiko} alt="Logo de Sushi Keiko" />
          <div>
          <div className="eyebrow">SUSHI KEIKO · VISTA PREVIA</div>
          <h1>Pedidos en seguimiento</h1>
          <p>Solo se muestran mesa, número de orden y estado general.</p>
          </div>
        </div>
        <span className="online"><i /> {cloudConfigured ? 'Actualización de Supabase' : 'Actualización local'}</span>
      </div>

      {!visible.length ? (
        <div className="empty large">No hay pedidos en proceso o listos.</div>
      ) : (
        <div className="preview-board large-board">
          {visible.map(o => (
            <article key={o.id} className={'preview-tile ' + (o.status === 'ready' ? 'ready' : '')}>
              <div className="preview-label">
                {o.tableId
                  ? (db.tables || []).find(t => t.id === o.tableId)?.name || 'Mesa'
                  : o.origin === 'delivery'
                    ? 'Delivery'
                    : 'Mostrador'}
              </div>
              <div className="preview-number">Orden #{o.id.slice(-6).toUpperCase()}</div>
              <div className="preview-status">{o.status === 'ready' ? '✓ LISTO' : '◷ EN PROCESO'}</div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}