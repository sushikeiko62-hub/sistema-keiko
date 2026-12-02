/** Segundo factor del propietario. El secreto TOTP NUNCA se guarda en el POS. */
import { supabase } from './supabase';

export async function inspectOwnerMfa() {
  if (!supabase) return { required: false };
  const { data: { user }, error: sessionError } = await supabase.auth.getUser();
  if (sessionError) throw sessionError;
  if (!user) return { required: false };
  // El usuario puede leer únicamente su propio perfil aun con AAL1 para activar MFA.
  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('role,active').eq('id', user.id).single();
  if (profileError) throw profileError;
  if (!profile.active) throw Error('Esta cuenta está inactiva.');
  if (profile.role !== 'owner') return { required: false };
  const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) throw aalError;
  if (aal?.currentLevel === 'aal2') return { required: false };
  const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
  if (factorsError) throw factorsError;
  const verified = factors?.totp?.find(f => f.status === 'verified');
  return { required: true, stage: verified ? 'challenge' : 'enroll', factorId: verified?.id || null };
}

export async function startOwnerMfaEnrollment() {
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Propietario Sushi Keiko' });
  if (error) throw error;
  if (!data?.id || !data?.totp?.qr_code) throw Error('Supabase no devolvió el código QR de seguridad.');
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

export async function confirmOwnerMfa(factorId, code) {
  if (!factorId || !/^\d{6}$/.test(code.trim())) throw Error('Introduce un código válido de seis dígitos.');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
  if (error) throw error;
  const { data, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || data?.currentLevel !== 'aal2') throw Error('No se pudo validar el segundo factor.');
  return true;
}

/** Para aprobaciones con una contraseña aislada del dueño, exigir también MFA. */
export async function verifyIsolatedOwnerMfa(client, totpCode) {
  if (!/^\d{6}$/.test((totpCode || '').trim())) throw Error('Introduce los seis dígitos del autenticador del dueño.');
  const { data: factors, error } = await client.auth.mfa.listFactors();
  if (error) throw error;
  const factor = factors?.totp?.find(f => f.status === 'verified');
  if (!factor) throw Error('La cuenta del dueño debe activar primero la verificación en dos pasos.');
  const verified = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totpCode.trim() });
  if (verified.error) throw Error('El código de seguridad del dueño es incorrecto o expiró.');
  const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.error || aal.data?.currentLevel !== 'aal2') throw Error('Falta verificar el segundo factor del dueño.');
}