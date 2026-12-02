import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { cloudConfigured, supabase } from '../lib/supabase';
import { changeCurrentUserPassword } from '../lib/passwordAuth';
import CampoClave from '../componentes/CampoClave';

export default function MiCuenta() {
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    if (supabase) supabase.auth.getUser().then(({ data }) => {
      if (active) setEmail(data?.user?.email || '');
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  return <div>
    <div className="page-heading">
      <div><h1>Mi cuenta</h1><p>Cambia tu propia contraseña sin modificar la de otros empleados.</p></div>
    </div>
    <section className="panel narrow">
      <div className="panel-header"><h2><KeyRound size={20} /> Cambiar contraseña</h2></div>
      <p className="help">Cuenta: {email || 'Consultando correo…'}. Por seguridad se comprobará tu contraseña actual.</p>
      <form onSubmit={async event => {
        event.preventDefault();
        setError('');
        setSaved(false);
        setSaving(true);
        try {
          await changeCurrentUserPassword(current, password, confirmation);
          setSaved(true);
          setCurrent('');
          setPassword('');
          setConfirmation('');
        } catch (err) { setError(err.message); }
        finally {setSaving(false);}
      }}>
        <label>Contraseña actual
          <CampoClave value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" required />
        </label>
        <label>Nueva contraseña
          <CampoClave value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" required minLength={12} />
        </label>
        <label>Repetir nueva contraseña
          <CampoClave value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" required minLength={12} />
        </label>
        <p className="help">Mínimo 12 caracteres, mayúsculas, minúsculas y números.</p>
        {error && <div className="error" role="alert">{error}</div>}
        {saved && <p className="password-success"><ShieldCheck size={20} /> Contraseña cambiada correctamente. Úsala en tu próximo inicio de sesión.</p>}
        <button className="btn primary" disabled={!cloudConfigured || saving}>{saving ? 'Actualizando…' : 'Actualizar contraseña'}</button>
      </form>
    </section>
  </div>;
}
