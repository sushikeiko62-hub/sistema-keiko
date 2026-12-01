import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../store';
/** Modal de doble verificación de una operación sensible, solo demostración local.
 * En producción la contraseña se revalida mediante un endpoint seguro. */
export default function Autorizacion({ accion, detalle, onApprove, onCancel }){
 const {authorize}=useApp();
 const [username,setUsername]=useState('');
 const [password,setPassword]=useState('');
 const [error,setError]=useState('');
 return <div className="auth-overlay" role="presentation" onClick={onCancel}>
  <section className="auth-dialog panel" role="dialog" aria-modal="true" aria-label="Autorización de administrador" onClick={e=>e.stopPropagation()}>
    <h2><ShieldCheck size={22}/> Autorización obligatoria</h2>
    <p>{detalle || accion}</p>
    <p className="help">El dueño o administrador debe introducir su propia cuenta y contraseña. No basta con confirmar la operación.</p>
    <form onSubmit={e=>{e.preventDefault();if(!authorize(username,password,accion,{detalle})){setError('Credenciales no autorizadas.');return;}onApprove();}}>
      <label>Usuario del dueño o administrador<input autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} required/></label>
      <label>Contraseña<input autoComplete="off" type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>
      {error&&<p className="error">{error}</p>}
      <div className="row"><button type="button" className="btn muted" onClick={onCancel}>Cancelar</button><button className="btn primary">Autorizar operación</button></div>
    </form>
  </section>
 </div>;
}
