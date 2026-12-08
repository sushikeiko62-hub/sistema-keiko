/** Comandos transaccionales: usuario, rol y sucursal se verifican en PostgreSQL. */
import { createClient } from '@supabase/supabase-js';
import { supabase, supabaseUrl, supabasePublishableKey } from './supabase';

export async function executeOperation(action, data = {}, requestId = crypto.randomUUID(), client = supabase) {
  if (!client) throw Error('Supabase no configurado.');
  const rpcName = ['employee_register','employee_set_active','employee_link_driver','attendance_mark','employee_purchase','payroll_run','payroll_run_v5'].includes(action) ? 'keiko_employee_operate' : 'keiko_operate';
  const { data: result, error } = await client.rpc(rpcName, {
    p_action: action, p_data: data, p_request_id: requestId
  });
  if (error) throw Error(error.message);
  return result;
}

/** El dueño introduce nuevamente su propia contraseña y autoriza en una sesión aislada.
 * La orden se ejecuta con el JWT del dueño, no con un permiso temporal de JS.
 */
export async function executeWithManager(email, password, action, data = {}) {
  if (!supabaseUrl || !supabasePublishableKey) throw Error('Nube no configurada');
  const isolated = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey:'keiko-auth-approval-'+crypto.randomUUID() }
  });
  try {
    const { data: auth, error } = await isolated.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !auth?.user) throw Error('Credenciales no válidas');
    const { data: profile, error: profileError } = await isolated.from('profiles')
      .select('role,active,permissions').eq('id', auth.user.id).maybeSingle();
    const needed=action==='set_discount_v5'?'sales_discount':action==='cancel_order'?'sales_cancel':null;
    if (profileError || !profile?.active || (profile.role !== 'owner' && !(needed&&(profile.permissions||[]).includes(needed)))) {
      throw Error('La cuenta no tiene autorización administrativa');
    }
    return await executeOperation(action, data, crypto.randomUUID(), isolated);
  } finally {
    await isolated.auth.signOut({scope:'local'}).catch(() => {});
  }
}
