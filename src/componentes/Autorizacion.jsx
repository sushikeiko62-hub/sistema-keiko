import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../store';
/** Modal de doble verificación. En nube se comprueba la contraseña del dueño
 * con Supabase Auth en una sesión aislada, sin conservarla en el navegador. */
export default function Autorizacion({ accion, detalle, onApprove, onCancel, onAuthorize }){
 const {authorize,cloudConfigured}=useApp();
 const [username,setUsername]=useState('');
 const [password,setPassword]=useState('');
 const [mfaCode,setMfaCode]=useState('');
 const [error,setError]=useState('');
 return <div className="auth-overlay" role="presentation" onClick={onCancel}>
  <section className="auth-dialog panel" role="dialog" aria-modal="true" aria-label="Autorización del dueño" onClick={e=>e.stopPropagation()}>
    <h2><ShieldCheck size={22}/> Autorización obligatoria</h2>
    <p>{detalle || accion}</p>
    <p className="help">El dueño debe ingresar su correo, contraseña y el código de su autenticador para autorizar esta operación. No basta con confirmar la operación.</p>
    <form onSubmit={async e=>{e.preventDefault();try{if(onAuthorize){await onAuthorize(username,password,mfaCode);}else{if(!await authorize(username,password,mfaCode,accion,{detalle})){setError('Credenciales no autorizadas o nube sin conexión.');return;}await onApprove();}}catch(err){setError(err.message)}finally{setPassword('');setMfaCode('');}}}>
      <label>Correo del dueño (Supabase)<input autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} required/></label>
      <label>Contraseña<input autoComplete="off" type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>
      {cloudConfigured&&<label>Código del autenticador del dueño (6 dígitos)<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={e=>setMfaCode(e.target.value.replace(/\D/g,'').slice(0,6))} required /></label>}
      {error&&<p className="error">{error}</p>}
      <div className="row"><button type="button" className="btn muted" onClick={onCancel}>Cancelar</button><button className="btn primary">Autorizar operación</button></div>
    </form>
  </section>
 </div>;
}