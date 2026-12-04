import {useApp} from '../store';
import {cloudPayload} from '../lib/cloudBridge';
import {Heading} from '../componentes/Comunes';
export default function Respaldos(){
 const {db,user,cloudConfigured,cloudState}=useApp();
 if(user?.role!=='owner'||!user.active)return <p className="error">Acceso exclusivo del dueño.</p>;
 const exportar=()=>{const datos=cloudPayload(db);const blob=new Blob([JSON.stringify({version:'keiko-v5-state',fecha:new Date().toISOString(),datos},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='keiko-estado-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <><Heading title="Respaldos y seguridad" subtitle="Copias manuales del estado y configuración del respaldo automático."/><section className="panel narrow"><h2>Copia manual del estado</h2><p>Descarga los datos del negocio visibles al dueño, sin contraseñas ni perfiles de acceso. El archivo contiene información financiera: guárdalo en un lugar seguro.</p><button className="btn primary" disabled={cloudConfigured&&(!cloudState.ready||!!cloudState.error)} onClick={exportar}>Descargar copia JSON</button><p className="help">No incluye toda la base PostgreSQL, Auth ni los archivos de Storage. No es una copia completa para recuperación.</p></section><section className="panel narrow"><h2>Respaldo diario por correo</h2><p>Envío automático pendiente de configurar y comprobar en el servidor. No se confirma ninguna entrega desde esta pantalla.</p><p className="help">No se permite importar copias ni sobrescribir producción desde esta pantalla.</p></section></>;
}
