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
      s.tables.push({ id: `mesa-${uid()}`, name: nombre, active: true, qrToken: crypto.randomUUID() });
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
          const url = t.qrToken ? `${window.location.origin}/pedido/${encodeURIComponent(t.qrToken)}` : null;
          const qrUrl = url ? `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}` : null;

          return (
            <div className="panel table-card" key={t.id}>
              <QrCode size={38} className="table-icon" />
              <h2>{t.name}</h2>
              <span className="badge badge-approved">{url ? 'QR individual seguro' : 'Generar QR'}</span>
              <div className="qr-placeholder">
                {qrUrl ? <img alt={`QR de ${t.name}`} src={qrUrl} /> : <p>Esta mesa requiere generar un nuevo código QR.</p>}
              </div>
              {url && <a className="btn muted full" href={url} target="_blank" rel="noreferrer">
                Abrir menú de mesa <ArrowRight size={15} />
              </a>}
              {url && <button className="btn text full" onClick={() => navigator.clipboard.writeText(url)}>Copiar enlace</button>}
              <button className="btn muted full" onClick={() => {
                if (!t.qrToken || window.confirm('¿Reemplazar el QR? El código anterior dejará de funcionar.')) {
                  update(s => { const row=s.tables.find(x=>x.id===t.id); if(row)row.qrToken=crypto.randomUUID(); return s; });
                }
              }}>{t.qrToken?'Regenerar QR':'Generar QR seguro'}</button>
            </div>
          );
        })}
      </div>

      <div className="notice">Cada mesa tiene un token QR exclusivo que no se muestra en el catálogo público. Al regenerarlo se invalida el código anterior. Para usarlo desde otros teléfonos, la web debe estar publicada en HTTPS.</div>
    </>
  );
}
