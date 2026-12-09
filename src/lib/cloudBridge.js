/**
 * Etapa 1: estado compartido con control de revisión, exclusivo para propietario.
 * Todos los módulos internos usan el mismo estado. No es el motor POS definitivo:
 * los cobros requerirán migrar a RPC normalizadas por sucursal y rol.
 */
import { createClient } from '@supabase/supabase-js';
import { supabase, supabaseUrl, supabasePublishableKey } from './supabase';

const FIELDS = [
  'settings', 'branches', 'tables', 'products', 'ingredients', 'orders',
  'sessions', 'stockMovements', 'branchStocks', 'authorizations', 'employees',
  'employeePurchases', 'attendance', 'payroll', 'trips', 'extraTrips', 'inventoryClosings', 'fxTrades', 'suppliers', 'expenses', 'employeeAdvances'
];

export function cloudPayload(db) {
  const payload = {};
  for (const key of FIELDS) {
    const value = db[key];
    if (value !== undefined) payload[key] = value;
  }
  // Las credenciales y los perfiles se administran SOLO con Supabase Auth.
  return JSON.parse(JSON.stringify(payload));
}

export function withCloudProfiles(payload, rows = []) {
  const profileUsers = rows.map(p => ({
    id: p.id,
    name: p.full_name || p.username || 'Usuario',
    username: p.username || '',
    role: p.role === 'manager' ? 'admin' : p.role,
    branchId: p.branch_id || 'central',
    permissions: Array.isArray(p.permissions) ? p.permissions : [],
    active: Boolean(p.active)
  }));
  return { ...payload, users: profileUsers };
}

export async function fetchOwnerContext() {
  if (!supabase) throw Error('Supabase no está configurado.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if(authError){
    // An outage is not a sign-out. Only a missing/invalid session clears identity.
    if(authError.name==='AuthSessionMissingError'||authError.status===401||authError.status===403)return null;
    throw authError;
  }
  if(!user)return null;
  const { data: current, error: profileError } = await supabase.from('profiles')
    .select('id,full_name,username,role,permissions,active,branch_id').eq('id', user.id).maybeSingle();
  if (profileError) throw profileError;
  if (!current?.active) throw Error('Perfil inactivo: solicita autorización al dueño.');
  if (current.role !== 'owner' && current.role !== 'manager') return { user, current, profiles: [current] };
  const { data: profiles, error: profilesError } = await supabase.from('profiles')
    .select('id,full_name,username,role,permissions,active,branch_id');
  if (profilesError) throw profilesError;
  return { user, current, profiles: profiles || [] };
}

export async function readCloudState(profile) {
  const {data,error}=await supabase.rpc('keiko_operator_snapshot');
  if(error)throw error;
  if(!data?.payload)throw Error('No se recibió el estado autorizado de la jornada.');
  return {payload:data.payload,revision:Number(data.revision)};
}

export async function selectCloudJornada(mode,branchId=null){
  const {data,error}=await supabase.rpc('keiko_select_jornada',{p_mode:mode,p_branch:branchId});
  if(error)throw error;
  if(!data?.userId)throw Error('No se confirmó la jornada.');
  return data;
}

export async function commitCloudState(revision, state) {
  const { data, error } = await supabase.rpc('keiko_commit_state', {
    p_expected_revision: revision, p_payload: cloudPayload(state)
  });
  if (error) throw error;
  return Number(data);
}

export async function confirmManagerPassword(email, password) {
  if (!supabase || !email || !password) return false;
  // Cliente efímero: verificar una segunda contraseña NUNCA reemplaza la sesión del cajero.
  const isolated = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey:'keiko-auth-approval-'+crypto.randomUUID() }
  });
  try {
    const { data, error } = await isolated.auth.signInWithPassword({ email: email.trim(), password });
    if (error || !data?.user) return false;
    const { data: manager, error: profileError } = await isolated.from('profiles')
      .select('role,active').eq('id', data.user.id).maybeSingle();
    return !profileError && Boolean(manager?.active) && manager.role === 'owner';
  } finally {
    await isolated.auth.signOut({scope:'local'}).catch(() => {});
  }
}

export async function getPublicBoard() {
  const { data, error } = await supabase.from('keiko_public_board')
    .select('business_name,whatsapp,products,tables,orders,updated_at')
    .eq('id','primary').maybeSingle();
  if (error) throw error;
  if (!data) throw Error('El menú público todavía no está publicado.');
  return data;
}
