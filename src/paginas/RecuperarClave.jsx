import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MailCheck, ShieldCheck } from 'lucide-react';
import logoKeiko from '../assets/keiko-logo.png';
import CampoClave from '../componentes/CampoClave';
import { supabase, cloudConfigured } from '../lib/supabase';
import { requestPasswordReset, applyRecoveredPassword } from '../lib/passwordAuth';

function Frame({ children }) {
  return (
    <div className="login-screen">
      <div className="login-card">
        <img src={logoKeiko} alt="Sushi Keiko" className="login-logo" />
        <div className="eyebrow">SEGURIDAD DE LA CUENTA</div>
        {children}
      </div>
    </div>
  );
}

export function SolicitarRecuperacion() {
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || '');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  return <Frame>
    <h1>Recuperar <span>contraseña</span></h1>
    <p>Te enviaremos un enlace al correo registrado en Sushi Keiko para elegir una contraseña nueva.</p>
    {sent ? <>
      <div className="password-success"><MailCheck size={23} /> Si el correo está registrado, recibirás las instrucciones para recuperar tu cuenta.</div>
      <p className="help">Revisa la bandeja de entrada y spam. Usa solamente el enlace más reciente; los enlaces anteriores pueden caducar.</p>
      <button type="button" className="btn muted full" onClick={() => {setSent(false);setError('');}}>Solicitar otro enlace</button>
    </> : <form onSubmit={async event => {
      event.preventDefault();
      setError('');
      setSending(true);
      try { await requestPasswordReset(email); setSent(true); }
      catch (err) { setError(err.message); }
      finally { setSending(false); }
    }}>
      <label>Correo electrónico
        <input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="usuario@correo.com" />
      </label>
      {error && <div role="alert" className="error">{error}</div>}
      <button className="btn primary full" disabled={!cloudConfigured || sending}>{sending ? 'Enviando enlace…' : 'Enviar enlace de recuperación'}</button>
    </form>}
    <Link className="password-inline-link" to="/">Volver al inicio de sesión</Link>
  </Frame>;
}

export function RestablecerClave() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('checking');
  const [newPassword, setNewPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!supabase) { setMode('invalid'); return; }
    let live = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!live) return;
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session)
        setMode(current => current === 'success' ? current : 'ready');
    });
    supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (live) setMode(current => current === 'success' || current === 'ready' ? current : (!sessionError && data?.session ? 'ready' : 'invalid'));
      })
      .catch(() => { if (live) setMode('invalid'); });
    return () => { live = false; subscription.unsubscribe(); };
  }, []);

  return <Frame>
    <h1>Crear contraseña <span>nueva</span></h1>
    {mode === 'checking' && <p>Validando enlace seguro de recuperación…</p>}
    {mode === 'invalid' && <>
      <p className="error" role="alert">El enlace de recuperación venció, fue utilizado o no es válido.</p>
      <Link className="btn primary full password-button-link" to="/recuperar-clave">Solicitar otro enlace</Link>
    </>}
    {mode === 'success' && <>
      <p className="password-success"><ShieldCheck size={22} /> Tu contraseña se actualizó. Ya puedes entrar con la nueva clave.</p>
      <button className="btn primary full" onClick={() => navigate('/')}>Ir al inicio de sesión</button>
    </>}
    {mode === 'ready' && <>
      <p>Introduce una contraseña nueva. No utilices claves compartidas por otros empleados.</p>
      <form onSubmit={async event => {
        event.preventDefault();
        setError('');
        setSaving(true);
        try {
          await applyRecoveredPassword(newPassword, repeatPassword);
          setNewPassword('');
          setRepeatPassword('');
          setMode('success');
        } catch (err) {setError(err.message);}
        finally {setSaving(false);}
      }}>
        <label>Nueva contraseña
          <CampoClave value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" required minLength={12} />
        </label>
        <label>Confirmar nueva contraseña
          <CampoClave value={repeatPassword} onChange={e => setRepeatPassword(e.target.value)} autoComplete="new-password" required minLength={12} />
        </label>
        <p className="help">Mínimo 12 caracteres, con letras mayúsculas, minúsculas y números.</p>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn primary full" disabled={saving}>{saving ? 'Guardando…' : 'Guardar nueva contraseña'}</button>
      </form>
    </>}
  </Frame>;
}
