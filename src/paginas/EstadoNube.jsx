/** Panel de diagnóstico real de Supabase, separado de la demo local. */
import React, { useEffect, useState } from 'react';
import { cloudConfigured, supabase } from '../lib/supabase';

export default function EstadoNube() {
  const [state, setState] = useState({ loading: true, message: 'Comprobando conexión…', user: null, tables: [] });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  useEffect(() => {
    if (!supabase) { setState({ loading: false, message: 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en .env.local', user: null, tables: [] }); return; }
    const check = async () => {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error || !user) { setState({ loading: false, message: 'Conexión configurada. Inicia sesión con una cuenta real de Supabase Auth.', user: null, tables: [] }); return; }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role,active,full_name').eq('id', user.id).maybeSingle();
      if (profileError || !profile?.active) { setState({ loading: false, message: 'Cuenta autenticada, pero falta perfil activo autorizado en public.profiles.', user, tables: [] }); return; }
      const names = ['products', 'orders', 'tables'];
      const checks = await Promise.all(names.map(async name => {
        const { count, error: e } = await supabase.from(name).select('*', { count: 'exact', head: true });
        return { name, count, error: e?.message };
      }));
      setState({ loading: false, message: 'Sesión válida: ' + (profile.full_name || profile.role), user, tables: checks });
    };
    check();
    const { data: listener } = supabase.auth.onAuthStateChange(() => { setTimeout(check, 0); });
    return () => listener.subscription.unsubscribe();
  }, []);
  async function login(e) {
    e.preventDefault();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setState(s => ({ ...s, message: error.message }));
    setPassword('');
  }
  async function logout() { await supabase.auth.signOut(); }
  return <main style={{ maxWidth: 620, margin: '40px auto', padding: 24 }}>
    <h1>Keiko · Conexión con Supabase</h1>
    <p>{state.message}</p>
    {!cloudConfigured && <p>Sin configuración de Supabase no se permiten operaciones de producción.</p>}
    {cloudConfigured && !state.user && <form onSubmit={login}>
      <label>Correo <input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label>Contraseña <input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
      <button type="submit">Entrar con Supabase</button>
    </form>}
    {state.user && <button onClick={logout}>Cerrar sesión de nube</button>}
    {state.tables.map(t => <p key={t.name}>{t.name}: {t.error || (t.count + ' registros')}</p>)}
    <p>Esta pantalla verifica autenticación y lectura. El estado del propietario se sincroniza con Supabase, pero las operaciones de caja y ventas todavía necesitan completar la integración transaccional antes de producción.</p>
  </main>;
}
