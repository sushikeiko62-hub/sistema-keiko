/**
 * MESAS Y CÓDIGOS QR
 * Cada mesa tiene un número fijo y una URL propia.
 * Se puede agregar una mesa, pero NO hay opción de renombrarla.
 */
import {useState} from 'react';
import { ArrowRight, Plus, QrCode } from 'lucide-react';
import { uid, useApp } from '../store';
import { cloudConfigured } from '../lib/supabase';
import { Heading } from '../componentes/Comunes';

export default function Tables() {
  const { db, catalogWrite } = useApp();
  const branch=db.settings.activeBranchId;
  const tables=db.tables.filter(t=>(t.branchId||'central')===branch);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');

  // NÚMERO AUTOMÁTICO: busca el número siguiente sin permitir nombres manuales.
  const addTable = async () => {
    if(busy||!branch)return;
    setBusy(true);setNotice('');
    try{
    const numeros = tables.map(t => Number(t.name?.match(/\d+/)?.[0] || 0));
    const siguiente = Math.max(0, ...numeros) + 1;
    const nombre = `Mesa ${String(siguiente).padStart(2, '0')}`;

    const ok=await catalogWrite('table_create',{branchId:branch},s => {
      s.tables.push({ id: `mesa-${uid()}`, name: nombre, branchId:branch, active: true, qrToken: crypto.randomUUID() });
      return s;
    });
    if(!ok)throw Error('No se confirmó el guardado.');setNotice('Mesa registrada.');
    }catch(e){setNotice(e.message);}finally{setBusy(false);}
  };

  return (
    <>
      <Heading title="Mesas y QR" subtitle="Cada mesa tiene un número fijo y un código QR propio.">
        <button className="btn muted" disabled={busy||!branch} onClick={addTable}>
          <Plus size={16} /> Agregar mesa
        </button>
      </Heading>

      {notice&&<p role="status" className="feedback">{notice}</p>}
      <div className="table-grid">
        {tables.map(t => {
          const url = cloudConfigured ? (t.qrToken ? `${window.location.origin}/pedido/${encodeURIComponent(t.qrToken)}` : '') : `${window.location.origin}/pedido/${encodeURIComponent(t.id)}`;
          const qrUrl = url ? `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}` : null;

          return (
            <div className="panel table-card" key={t.id}>
              <QrCode size={38} className="table-icon" />
              <h2>{t.name}</h2>
              <span className="badge badge-approved">QR individual</span>
              <div className="qr-placeholder">
                {qrUrl ? <img alt={`QR de ${t.name}`} src={qrUrl} /> : <p className="help">QR antiguo: crea una mesa nueva para generar el enlace seguro.</p>}
              </div>
              <a className="btn muted full" href={url || undefined} target="_blank" rel="noreferrer">
                Abrir menú de mesa <ArrowRight size={15} />
              </a>
              <button className="btn text full" disabled={!url} onClick={() => navigator.clipboard.writeText(url)}>Copiar enlace</button>
            </div>
          );
        })}
      </div>

      <div className="notice">Los QR usan identificadores aleatorios. Los pedidos de mesa se envían a Supabase sin otorgar acceso público a los datos privados.</div>
    </>
  );
}