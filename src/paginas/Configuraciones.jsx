import {useState} from 'react';
import { ExternalLink, Settings } from 'lucide-react';
import { moneyBs, useApp } from '../store';
import { supabase } from '../servicios/supabase';
import { hayTasaVerificada, tasaPuedeEstarDesactualizada } from '../servicios/tasaBCV';
import { Heading } from '../componentes/Comunes';
function SettingsPanel() {
  const { db, update, syncBcvRate, bcvStatus, bcvError } = useApp();
  const [form, setForm] = useState(() => ({
    businessName: db.settings.businessName,
    whatsapp: db.settings.whatsapp
  }));
  const [saved, setSaved] = useState(false);
  const verificada = hayTasaVerificada(db.settings);
  const meta = db.settings.bcvRateMeta;
  const desactualizada = verificada && tasaPuedeEstarDesactualizada(db.settings);

  return (
    <section className="panel narrow">
      <div className="panel-header">
        <h2>Configuración del negocio</h2>
        <Settings size={19} />
      </div>

      <label>
        Nombre del restaurante
        <input value={form.businessName} onChange={e => { setForm({ ...form, businessName: e.target.value }); setSaved(false); }} />
      </label>
      <label>
        WhatsApp de delivery (código internacional sin +)
        <input placeholder="584121234567" value={form.whatsapp} onChange={e => { setForm({ ...form, whatsapp: e.target.value.replace(/\D/g, '') }); setSaved(false); }} />
      </label>
      <button className="btn primary" onClick={() => {
        update(s => {
          s.settings.businessName = form.businessName.trim() || s.settings.businessName;
          s.settings.whatsapp = form.whatsapp;
          return s;
        });
        setSaved(true);
      }}>
        Guardar configuración
      </button>
      {saved && <p className="feedback">Cambio registrado; verifica que la sincronización termine sin errores.</p>}

      <div className="bcv-settings-card">
        <div className="panel-header">
          <h3>Tasa oficial BCV · automática</h3>
          <span className={'badge ' + (verificada && !desactualizada ? 'badge-approved' : 'badge-pending')}>
            {bcvStatus === 'consultando' ? 'Consultando' : bcvStatus === 'sin-conexion' ? 'Sin conexión' : desactualizada ? 'Revisar vigencia' : verificada ? 'Actualizada' : 'Pendiente'}
          </span>
        </div>
        <div className="bcv-amount">{verificada ? moneyBs(db.settings.bsPerUsd) : 'Tasa no disponible'} <small>por 1 USD</small></div>
        <p className="help">Fuente: {meta?.fuente || 'Sin sincronizar'}.</p>
        {meta?.fechaVigencia && <p className="help">Fecha de vigencia publicada: {meta.fechaVigencia}.</p>}
        {meta?.consultadoEn && <p className="help">Última consulta exitosa: {new Date(meta.consultadoEn).toLocaleString('es-VE')}.</p>}
        {bcvStatus === 'sin-conexion' && <p className="feedback">{bcvError} Se mantiene la última tasa guardada, si existe.</p>}
        {desactualizada && <p className="feedback">La tasa guardada puede estar desactualizada; revisa la fecha de vigencia.</p>}
        <div className="row">
          <button className="btn primary" onClick={syncBcvRate} disabled={bcvStatus === 'consultando'}>
            {bcvStatus === 'consultando' ? 'Consultando...' : 'Actualizar tasa ahora'}
          </button>
          <a className="btn muted" href="https://www.bcv.org.ve/" target="_blank" rel="noreferrer">
            Ver página del BCV <ExternalLink size={16} />
          </a>
        </div>
        <p className="help">Consulta automática al iniciar, al volver a la pestaña y cada 30 minutos. Datos de proveedores externos que reproducen la tasa BCV; no es una conexión oficial directa.</p>
      </div>
    </section>
  );
}


export default function Configuraciones(){
  const {db, syncError, user}=useApp();
  const [mensaje,setMensaje]=useState('');
  const exportar=()=>{
    if(user?.role!=='owner'){setMensaje('El respaldo solo está disponible para el dueño.');return;}
    const seguro={...db,users:(db.users||[]).map(({password,...u})=>u)};
    const blob=new Blob([JSON.stringify({version:'sushi-keiko-v4-cloud',fecha:new Date().toISOString(),datos:seguro},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download='sushi-keiko-respaldo-'+new Date().toISOString().slice(0,10)+'.json';
    a.click();URL.revokeObjectURL(url);
    setMensaje('Se descargó una copia manual. Guárdala en un lugar privado.');
  };
  return <><Heading title="Configuraciones" subtitle="Datos del negocio, conexión con Supabase y respaldos manuales."/>
    <section className="panel narrow"><h2>Estado de almacenamiento</h2>
      <p className="help">{!supabase?'Supabase no está configurado en este entorno. Revisa las variables VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY.':syncError?'Existe un problema de sincronización. No realices más cambios hasta resolverlo.':'Cliente Supabase configurado. Los cambios del dueño se envían a la nube con control de revisión.'}</p>
      {syncError&&<p role="alert" className="error">{syncError}</p>}
      <p className="help">Ventas y caja necesitan completar la integración transaccional de PostgreSQL antes de usarse con dinero real.</p>
    </section>
    <SettingsPanel/>
    <section className="panel narrow"><h2>Respaldo manual</h2>
      <p className="help">Descarga una copia JSON de los datos de esta sesión. Supabase tiene programada una instantánea interna diaria a las 03:00 (hora de Venezuela), con retención de 60 días. Estas instantáneas están dentro de la misma base y NO sustituyen respaldos independientes. Para evitar pérdidas y accesos indebidos, se ha deshabilitado restaurar o reiniciar todo el sistema desde el navegador.</p>
      <button className="btn primary" onClick={exportar}>Descargar copia JSON</button>
    </section>
    {mensaje&&<p className="feedback" role="status">{mensaje}</p>}
  </>;
}
