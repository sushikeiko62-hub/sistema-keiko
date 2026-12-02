/** Comandos transaccionales: usuario, rol y sucursal se verifican en PostgreSQL. */
import { createClient } from '@supabase/supabase-js';
import { supabase, supabaseUrl, supabasePublishableKey } from './supabase';
import { verifyIsolatedOwnerMfa } from './mfa';

export async function executeOperation(action, data = {}, requestId = crypto.randomUUID(), client = supabase) {
  if (!client) throw Error('Supabase no configurado.');
  const rpcName = ['employee_register','attendance_mark','employee_purchase','payroll_run'].includes(action) ? 'keiko_employee_operate' : 'keiko_operate';
  const { data: result, error } = await client.rpc(rpcName, {
    p_action: action, p_data: data, p_request_id: requestId
  });
  if (error) throw Error(error.message);
  return result;
}

/** El dueño introduce nuevamente su propia contraseña y autoriza en una sesión aislada.
 * La orden se ejecuta con el JWT del dueño, no con un permiso temporal de JS.
 */
export async function executeWithManager(email, password, mfaCode, action, data = {}) {
  if (!supabaseUrl || !supabasePublishableKey) throw Error('Nube no configurada');
  const isolated = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  try {
    const { data: auth, error } = await isolated.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !auth?.user) throw Error('Credenciales no válidas');
    const { data: profile, error: profileError } = await isolated.from('profiles')
      .select('role,active').eq('id', auth.user.id).maybeSingle();
    if (profileError || !profile?.active || profile.role !== 'owner') {
      throw Error('La cuenta no tiene autorización administrativa');
    }
    await verifyIsolatedOwnerMfa(isolated, mfaCode);
    return await executeOperation(action, data, crypto.randomUUID(), isolated);
  } finally {
    await isolated.auth.signOut().catch(() => {});
  }
}