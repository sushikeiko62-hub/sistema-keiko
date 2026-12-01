/** Pantalla pública: solo datos sanitizados en public.keiko_public_board. */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../servicios/supabase';
import logoKeiko from '../assets/keiko-logo.png';

export default function PublicOrderPreview() {
  const [db, setDb] = useState({orders:[],tables:[]});
  const [error,setError] = useState('');
  const [lastSync,setLastSync] = useState(null);
  useEffect(() => {
    let alive=true;
    let busy=false;
    const refresh=async()=>{
      if(busy)return;
      if(!supabase){if(alive)setError('Falta configurar el servicio en la nube.');return;}
      busy=true;
      try{
        const {data,error}=await supabase.from('keiko_public_board')
          .select('orders,tables,updated_at').eq('id','primary').maybeSingle();
        if(error)throw error;
        if(alive){setDb({orders:data?.orders||[],tables:data?.tables||[]});setLastSync(new Date());setError('');}
      }catch(e){if(alive)setError('No se pudo actualizar: '+e.message);}
      finally{busy=false;}
    };
    refresh();
    const timer=setInterval(refresh,5000);
    return()=>{alive=false;clearInterval(timer);};
  },[]);
  const visible=useMemo(()=>db.orders.filter(o=>['approved','preparing','ready'].includes(o.status)),[db.orders]);
  return <section className="preview-page public-preview-page">
    <div className="preview-topbar">
      <div className="preview-brand-heading">
        <img className="preview-logo" src={logoKeiko} alt="Logo de Sushi Keiko" />
        <div><div className="eyebrow">SUSHI KEIKO · SEGUIMIENTO</div>
          <h1>Pedidos en seguimiento</h1>
          <p>Solo se muestran mesa, número de orden y estado general.</p>
        </div>
      </div>
      <span className="online"><i /> {error?'Sin conexión':'Nube · cada 5 segundos'}</span>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!visible.length?<div className="empty large">No hay pedidos en proceso o listos.</div>:
    <div className="preview-board large-board">
      {visible.map(o=><article key={o.id} className={'preview-tile '+(o.status==='ready'?'ready':'')}>
        <div className="preview-label">{o.tableId
          ? db.tables.find(t=>t.id===o.tableId)?.name||'Mesa'
          : o.origin==='delivery'?'Delivery':'Mostrador'}</div>
        <div className="preview-number">Orden #{String(o.id||'').slice(-6).toUpperCase()}</div>
        <div className="preview-status">{o.status==='ready'?'✓ LISTO':'◷ EN PROCESO'}</div>
      </article>)}
    </div>}
  </section>;
}
