import { createClient } from '@supabase/supabase-js';
import { supabase, supabaseUrl, supabasePublishableKey } from './supabase';
import { passwordValidationError } from './passwordRules';

function requireCloud() {
  if (!supabase) throw Error('Supabase no está configurado. No se puede cambiar una contraseña en modo demostración.');
}

/** El enlace siempre regresa al dominio donde el usuario solicitó recuperarlo. */
export function recoveryRedirectUrl(origin) {
  return origin.replace(/\/+$/, '') + '/restablecer-clave';
}

export async function requestPasswordReset(email) {
  requireCloud();
  const cleaned = (email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned))
    throw Error('Introduce un correo electrónico válido.');
  const { error } = await supabase.auth.resetPasswordForEmail(cleaned, {
    redirectTo: recoveryRedirectUrl(window.location.origin)
  });
  if (error) throw Error('No se pudo enviar el enlace: ' + error.message);
  return true;
}

/** El enlace de Supabase crea una sesión de recuperación limitada. */
export async function applyRecoveredPassword(password, confirmation) {
  requireCloud();
  const validation = passwordValidationError(password, confirmation);
  if (validation) throw Error(validation);
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session) throw Error('El enlace caducó o no es válido. Solicita uno nuevo.');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw Error('No se pudo actualizar la contraseña: ' + error.message);
  // Salir obliga a entrar con la nueva contraseña, sin dejar una sesión de
  // recuperación activa en el navegador compartido del restaurante.
  await supabase.auth.signOut();
  return true;
}

/** Reautenticación con la clave actual SIN reemplazar la sesión del POS. */
export async function changeCurrentUserPassword(current, next, confirmation) {
  requireCloud();
  const validation = passwordValidationError(next, confirmation);
  if (validation) throw Error(validation);
  if (!current) throw Error('Introduce primero tu contraseña actual.');
  if (current === next) throw Error('La contraseña nueva debe ser diferente a la actual.');
  const { data, error: profileError } = await supabase.auth.getUser();
  if (profileError || !data?.user?.email) throw Error('Inicia sesión con tu correo para cambiar la contraseña.');

  const isolated = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  try {
    const { error: verifyError } = await isolated.auth.signInWithPassword({
      email: data.user.email,
      password: current
    });
    if (verifyError) throw Error('La contraseña actual es incorrecta o no se pudo verificar.');
    const { error: updateError } = await supabase.auth.updateUser({ password: next });
    if (updateError) throw Error('No se pudo actualizar la contraseña: ' + updateError.message);
    return true;
  } finally {
    await isolated.auth.signOut().catch(() => {});
  }
}
