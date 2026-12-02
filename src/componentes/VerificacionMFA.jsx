import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import logoKeiko from '../assets/keiko-logo.png';
import { confirmOwnerMfa, startOwnerMfaEnrollment } from '../lib/mfa';

/** Bloquea el panel del dueño hasta disponer de una sesión AAL2. */
export default function VerificacionMFA({ gate, onVerified, onSignOut }) {
  const [enrollment, setEnrollment] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const start = async () => {
    setBusy(true);setError('');
    try { setEnrollment(await startOwnerMfaEnrollment()); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const verify = async e => {
    e.preventDefault();setBusy(true);setError('');
    try {
      await confirmOwnerMfa(gate.stage === 'enroll' ? enrollment?.factorId : gate.factorId, code);
      setDone(true);setEnrollment(null);setCode('');
      await onVerified();
    } catch (e) { setError(e.message);setDone(false); }
    finally { setBusy(false); }
  };
  return <div className="login-screen"><div className="login-card" style={{ maxWidth: 470 }}>
    <img src={logoKeiko} alt="Sushi Keiko" className="login-logo" />
    <ShieldCheck size={30} aria-hidden="true" />
    <h1>Seguridad del propietario</h1>
    <p>La contraseña ya fue verificada. Para abrir las operaciones del dueño necesitamos el código de tu aplicación autenticadora.</p>
    {gate.stage === 'enroll' && !enrollment && !done && <>
      <p className="help">Primera configuración: instala un autenticador en tu teléfono y vincula tu cuenta. Este proceso se realiza una sola vez.</p>
      <button className="btn primary full" type="button" disabled={busy} onClick={start}>{busy ? 'Preparando…' : 'Activar verificación en dos pasos'}</button>
    </>}
    {enrollment && <>
      <p className="help">Escanea este QR con tu aplicación de autenticación. No compartas la imagen ni la clave con nadie.</p>
      <img alt="QR privado para activar el segundo factor del dueño" src={enrollment.qrCode} style={{ maxWidth: 220, margin: '10px auto', display: 'block', background: 'white', padding: 8 }} />
      <details><summary>¿No puedes escanear el QR?</summary><p className="help">Introduce esta clave manualmente en tu autenticador. No la guardes en capturas ni mensajes.</p><code style={{ overflowWrap:'anywhere' }}>{enrollment.secret}</code></details>
    </>}
    {(gate.stage === 'challenge' || enrollment) && !done && <form onSubmit={verify}>
      <label>Código del autenticador (6 dígitos)
        <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g,'').slice(0,6))} required />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="btn primary full" disabled={busy || code.length !== 6}>{busy ? 'Verificando…' : 'Verificar y entrar'}</button>
    </form>}
    {!enrollment && error && <p role="alert" className="error">{error}</p>}
    {done && <p className="feedback">Segundo factor verificado. Cargando panel…</p>}
    <button className="btn muted" type="button" onClick={onSignOut}>Cerrar sesión</button>
  </div></div>;
}