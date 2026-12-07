import {tasaOperativaBs,REGLA_BS} from '../lib/redondeoBs';
import {useState} from 'react';
import { ExternalLink, Settings } from 'lucide-react';
import { moneyBs, useApp, KEY } from '../store';
import { hayTasaVerificada, tasaPuedeEstarDesactualizada } from '../servicios/tasaBCV';
import { Heading } from '../componentes/Comunes';
import Autorizacion from '../componentes/Autorizacion';
function SettingsPanel() {
  const { db, user, update, catalogWrite, syncBcvRate, bcvStatus, bcvError } = useApp();
  const [manualEuro,setManualEuro]=useState('');
  const [manualStatus,setManualStatus]=useState('');
  const [form, setForm] = useState(() => ({
    businessName: db.settings.businessName,
    whatsapp: db.settings.whatsapp
  }));
  const [saved, setSaved] = useState(false);
  const [saveError,setSaveError]=useState('');
  const [saving,setSaving]=useState(false);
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
      <button className="btn primary" disabled={saving} onClick={async () => {
        setSaving(true);setSaveError('');setSaved(false);
        try{const ok=await catalogWrite('settings_save',{businessName:form.businessName.trim()||db.settings.businessName,whatsapp:form.whatsapp},s => {
          s.settings.businessName = form.businessName.trim() || s.settings.businessName;
          s.settings.whatsapp = form.whatsapp;
          return s;
        });
        if(!ok)throw Error('No se confirmó el guardado.');setSaved(true);
        }catch(e){setSaveError(e.message);}finally{setSaving(false);}
      }}>
        Guardar configuración
      </button>
      {saveError&&<p className="error">{saveError}</p>}
      {saved && <p className="feedback">Configuración guardada.</p>}

      <div className="bcv-settings-card">
        <div className="panel-header">
          <h3>Tasa euro BCV · automática</h3>
          <span className={'badge ' + (verificada && !desactualizada ? 'badge-approved' : 'badge-pending')}>
            {bcvStatus === 'consultando' ? 'Consultando' : bcvStatus === 'sin-conexion' ? 'Sin conexión' : desactualizada ? 'Revisar vigencia' : verificada ? 'Actualizada' : 'Pendiente'}
          </span>
        </div>
        <div className="bcv-amount">{verificada ? moneyBs(db.settings.bsPerUsd) : 'Tasa no disponible'} <small>por 1 EUR</small></div>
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
        <p className="help">Consulta automática al iniciar, al volver a la pestaña y cada 30 minutos. Datos de proveedores externos que reproducen la tasa euro BCV; no es una conexión oficial directa.</p>
        {meta?.manual && <p className="feedback">Tasa EUR/VES introducida manualmente por el dueño: comprueba su vigencia.</p>}
        {user?.role==='owner' && bcvStatus==='sin-conexion' && <div className="section-foot">
          <h3>Entrada manual de emergencia (solo dueño)</h3>
          <p className="help">Disponible únicamente cuando falla la consulta automática. Registra fuente manual, moneda, fecha y usuario autorizador. No se presenta como cotización automática verificada.</p>
          <label>Bolívares por 1 euro (EUR/VES)<input type="number" min="0.0001" step="0.0001" value={manualEuro} onChange={e=>setManualEuro(e.target.value)}/></label>
          <button className="btn muted" disabled={!Number.isFinite(Number(manualEuro))||Number(manualEuro)<=0||Number(manualEuro)>1000000} onClick={async()=>{
            const original=Number(manualEuro),value=tasaOperativaBs(original);
            const saved=await update(state=>({...state,settings:{...state.settings,bsPerUsd:value,bcvRateMeta:{fuente:'Manual autorizada',tasaOriginal:original,reglaRedondeo:REGLA_BS,moneda:'EUR',manual:true,autorizadoPor:user.id,fechaVigencia:new Date().toISOString().slice(0,10),consultadoEn:new Date().toISOString()}}}));
            setManualStatus(saved?'Tasa manual guardada con auditoría de autor.':'No se pudo guardar la tasa manual.');
            if(saved)setManualEuro('');
          }}>Guardar tasa manual de emergencia</button>
          {manualStatus&&<p className="feedback">{manualStatus}</p>}
        </div>}
      </div>
    </section>
  );
}


export default function Configuraciones(){
 const {db,user,update,cloudConfigured,cloudState}=useApp();
 const [pendiente,setPendiente]=useState(null);
 const [mensaje,setMensaje]=useState('');
 const exportar=()=>{const blob=new Blob([JSON.stringify({version:'sushi-keiko-v4-local',fecha:new Date().toISOString(),datos:db},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='sushi-keiko-respaldo-'+new Date().toISOString().slice(0,10)+'.json';a.click();URL.revokeObjectURL(url);};
 const importar=async(file)=>{try{const raw=JSON.parse(await file.text());if(!raw?.datos || !Array.isArray(raw.datos.users)||!Array.isArray(raw.datos.orders))throw Error('Formato incompatible');setPendiente({tipo:'restaurar',datos:raw.datos});setMensaje('');}catch(e){setMensaje('No se pudo leer el respaldo: '+e.message);}};
 return <><Heading title="Configuraciones" subtitle="Ajustes del restaurante, reinicio y respaldo manual de demostración."/>
 <section className="panel narrow"><h2>Estado de la nube</h2>
 <p className="help"><strong>{cloudConfigured && cloudState.ready ? 'Conectado a PostgreSQL (fase 1, dueño)' : 'Conexión no disponible'}.</strong> {cloudConfigured ? 'Los módulos internos comparten un estado central con control de revisión. No utilizar esta fase con cobros reales hasta habilitar transacciones por rol.' : 'Configura Supabase para habilitar la nube.'}</p>
 <p className="help">Pendiente: flujos por empleado y sucursal, respaldo independiente y transacciones POS normalizadas.</p>
 </section>
 <SettingsPanel/>
 {user?.role==='owner'&&<><section className="panel narrow"><h2>Copias de seguridad</h2>
 <p className="help">Descarga un respaldo JSON de los datos locales. No reemplaza los respaldos automáticos independientes de PostgreSQL y archivos en la nube.</p>
 <div className="row"><button className="btn primary" onClick={exportar}>Descargar respaldo local</button></div>
 {!cloudConfigured && <label>Importar respaldo local (requiere autorización)<input type="file" accept="application/json,.json" onChange={e=>{const file=e.target.files?.[0];if(file)importar(file);e.target.value='';}}/></label>}
 </section>
 <section className="panel narrow"><h2>Reiniciar datos de demostración</h2>
 <p className="help">Deshabilitado cuando la nube está conectada para evitar pérdidas o restauraciones no autorizadas.</p>
 <button className="btn muted" disabled={cloudConfigured} onClick={()=>setPendiente({tipo:'reiniciar'})}>Reiniciar demostración</button></section></>}
 {mensaje&&<p className="feedback">{mensaje}</p>}
 {pendiente&&<Autorizacion accion={pendiente.tipo==='reiniciar'?'reinicio de datos':'restauración de respaldo'} detalle={'Confirma '+pendiente.tipo+' con la contraseña del dueño.'} onCancel={()=>setPendiente(null)} onApprove={()=>{
   if(pendiente.tipo==='reiniciar'){[KEY,'sushi-keiko-prototype-v2','sushi-keiko-prototype-v1','koi-sushi-prototype-v1'].forEach(k=>localStorage.removeItem(k));window.location.reload();}
   else {localStorage.setItem(KEY,JSON.stringify(pendiente.datos));window.location.reload();}
 }}/>}</>;
}
