/**
 * MESAS Y CÓDIGOS QR
 * Cada mesa tiene un número fijo y una URL propia.
 * Se puede agregar una mesa, pero NO hay opción de renombrarla.
 */
import { ArrowRight, Plus, QrCode } from 'lucide-react';
import { uid, useApp } from '../store';
import { Heading } from '../componentes/Comunes';

export default function Tables() {
  const { db, update } = useApp();

  // NÚMERO AUTOMÁTICO: busca el número siguiente sin permitir nombres manuales.
  const addTable = () => {
    const numeros = db.tables.map(t => Number(t.name?.match(/\d+/)?.[0] || 0));
    const siguiente = Math.max(0, ...numeros) + 1;
    const nombre = `Mesa ${String(siguiente).padStart(2, '0')}`;

    update(s => {
      s.tables.push({ id: `mesa-${uid()}`, name: nombre, active: true });
      return s;
    });
  };

  return (
    <>
      <Heading title="Mesas y QR" subtitle="Cada mesa tiene un número fijo y un código QR propio.">
        <button className="btn muted" onClick={addTable}>
          <Plus size={16} /> Agregar mesa
        </button>
      </Heading>

      <div className="table-grid">
        {db.tables.map(t => {
          const url = `${window.location.origin}/pedido/${encodeURIComponent(t.id)}`;
          const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}`;

          return (
            <div className="panel table-card" key={t.id}>
              <QrCode size={38} className="table-icon" />
              <h2>{t.name}</h2>
              <span className="badge badge-approved">QR individual</span>
              <div className="qr-placeholder">
                <img alt={`QR de ${t.name}`} src={qrUrl} />
              </div>
              <a className="btn muted full" href={url} target="_blank" rel="noreferrer">
                Abrir menú de mesa <ArrowRight size={15} />
              </a>
              <button className="btn text full" onClick={() => navigator.clipboard.writeText(url)}>Copiar enlace</button>
            </div>
          );
        })}
      </div>

      <div className="notice">En localhost, el QR solo funciona en el mismo equipo. Para usarlo en otros dispositivos necesitarás publicar la aplicación más adelante.</div>
    </>
  );
}
