import {Code2, ShieldCheck, Activity, ExternalLink} from 'lucide-react';
import {useApp} from '../store';
import {Heading} from '../componentes/Comunes';
import {permisoUsuario} from '../permisos';

const repo='https://github.com/sushikeiko62-hub/sistema-keiko';
export default function PanelTecnico(){
 const {user,cloudConfigured,cloudState}=useApp();
 if(!cloudConfigured||!cloudState.ready||!permisoUsuario(user,'tecnico'))return <p className="error" role="alert">Acceso técnico no autorizado.</p>;
 return <>
 <Heading title="Panel técnico privado" subtitle="Desarrollo, mantenimiento y diagnóstico de Sushi Keiko"/>
 <section className="panel"><h2><ShieldCheck size={20}/> Sesión técnica</h2><p>Cuenta autenticada: {user.name}</p><p className="help">Acceso concedido explícitamente. No eleva privilegios de las operaciones comerciales.</p></section>
 <div className="two-cols">
 <section className="panel"><h2><Code2 size={20}/> Código fuente</h2><p>React · Vite · Supabase · GitHub</p><div className="row"><a className="btn muted" href={repo} target="_blank" rel="noopener noreferrer">Repositorio <ExternalLink size={15}/></a><a className="btn muted" href={repo+'/tree/feature/ventas-autorizaciones-descuentos-qa'} target="_blank" rel="noopener noreferrer">Rama V5 <ExternalLink size={15}/></a><a className="btn muted" href={repo+'/actions'} target="_blank" rel="noopener noreferrer">Pruebas CI <ExternalLink size={15}/></a></div></section>
 <section className="panel"><h2><Activity size={20}/> Diagnóstico de conexión</h2><p>Supabase: {cloudState.error?'Error detectado':'Sesión conectada'}</p><p>Entorno del cliente: {import.meta.env.MODE}</p><p className="help">Los registros técnicos detallados y la administración de infraestructura requieren los permisos correspondientes en cada servicio.</p></section>
 </div>
 <section className="panel"><h2>Control de mantenimiento</h2><p>Consultar el código y los resultados de compilación no publica cambios. Las migraciones, respaldos, restauraciones y despliegues requieren procedimientos independientes y registro de auditoría.</p></section>
 </>;
}
