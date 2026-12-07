// Sushi Keiko: administración de empleados. SERVIDOR ÚNICAMENTE.
import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import {canCreateUser,authorizeUserCreation} from './policy.mjs';

const allowedOrigin = Deno.env.get('KEIKO_ALLOWED_ORIGIN') || 'https://sistema-keiko.netlify.app';
const headers = {'Access-Control-Allow-Origin': allowedOrigin, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json'};
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status, headers});
const allowedRoles = new Set(['manager', 'cashier', 'branch', 'kitchen', 'delivery']);
const allowedPages = new Set(['principal','ventas','caja','menu','mesas','cocina','delivery','sucursal','recetas','empleados','consumos','reportes','divisas','sucursales','usuarios','gastos','nomina','vales','configuraciones','tecnico','sales_discount','sales_cancel','delivery_reassign','delivery_settle']);
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null,{headers,status:204});
  if (req.method !== 'POST') return reply({error:'Método no permitido'},405);
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return reply({error:'Sesión requerida'},401);
    const url = Deno.env.get('SUPABASE_URL');
    const publishable = Deno.env.get('SUPABASE_ANON_KEY');
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !publishable || !secret) return reply({error:'Servidor no configurado'},503);
    const publicClient = createClient(url, publishable,{auth:{persistSession:false}});
    const {data:{user},error:authError} = await publicClient.auth.getUser(jwt);
    if (authError || !user) return reply({error:'Sesión inválida'},401);
    const adminClient = createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:owner,error:roleError} = await adminClient.from('profiles').select('id,role,active,permissions').eq('id',user.id).maybeSingle();
    const body = await req.json();
    const action = String(body?.action || 'create');
    if(roleError||!owner?.active||(action==='create'?!canCreateUser(owner):owner.role!=='owner')) return reply({error:'Permiso de administración de usuarios no concedido'},403);
    if (action === 'set_active') {
      const targetId = String(body?.userId || '');
      const active = body?.active;
      if (!/^[a-f0-9-]{36}$/i.test(targetId) || targetId === user.id || typeof active !== 'boolean') return reply({error:'Usuario o estado no válido'},400);
      const {data:target,error:targetError} = await adminClient.from('profiles').select('id,role,active').eq('id',targetId).maybeSingle();
      if (targetError || !target || target.role === 'owner') return reply({error:'Cuenta no disponible'},403);
      // Al desactivar, primero revocar acceso a datos. Si el bloqueo Auth falla,
      // el perfil sigue inactivo (fail closed). Al reactivar, desbloquear primero.
      if (!active) {
        const {error} = await adminClient.from('profiles').update({active:false}).eq('id',targetId).neq('role','owner');
        if (error) return reply({error:'No se pudo desactivar el perfil'},500);
      }
      const authChange = await adminClient.auth.admin.updateUserById(targetId,{ban_duration:active?'none':'876000h'});
      if (authChange.error) return reply({error:active?'No se pudo reactivar Auth':'Perfil desactivado; no se pudo completar el bloqueo Auth. Reintenta.'},500);
      if (active) {
        const {error} = await adminClient.from('profiles').update({active:true}).eq('id',targetId).neq('role','owner');
        if (error) return reply({error:'No se pudo reactivar el perfil'},500);
      }
      console.info('keiko-admin-users access', active, 'by',user.id,'target',targetId);
      return reply({ok:true});
    }
    const password = String(body?.password || '');
    if (password.length < 12 || password.length > 128) return reply({error:'La contraseña debe tener de 12 a 128 caracteres'},400);
    if (action === 'reset_password') {
      const targetId = String(body?.userId || '');
      if (!/^[a-f0-9-]{36}$/i.test(targetId) || targetId === user.id) return reply({error:'Usuario no válido'},400);
      const {data:target} = await adminClient.from('profiles').select('id,role').eq('id',targetId).maybeSingle();
      if (!target || target.role === 'owner') return reply({error:'Cuenta no disponible'},403);
      const changed = await adminClient.auth.admin.updateUserById(targetId,{password});
      if (changed.error) return reply({error:'No se pudo cambiar la contraseña'},400);
      console.info('keiko-admin-users password-reset by', user.id, 'target', targetId);
      return reply({ok:true});
    }
    if (action !== 'create') return reply({error:'Acción desconocida'},400);
    const email = String(body?.email || '').trim().toLowerCase();
    const fullName = String(body?.fullName || '').trim();
    const role = String(body?.role || '');
    // Compatibilidad de esquema: no hay sucursal asignada al perfil.
    const branchId = 'sin-sede';
    const permissions = Array.isArray(body?.permissions) ? [...new Set(body.permissions.filter((p:unknown)=>typeof p==='string' && allowedPages.has(p as string) && (p !== 'tecnico' || role === 'manager')))] : [];
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length>254 || fullName.length<2 || fullName.length>120 || !allowedRoles.has(role)) return reply({error:'Datos del empleado inválidos'},400);
    if (!Array.isArray(body?.permissions)||body.permissions.some((p:unknown)=>typeof p!=='string'||!allowedPages.has(p as string)||(p==='tecnico'&&role!=='manager'))||!authorizeUserCreation(owner,role,permissions)) return reply({error:'No puedes conceder ese rol o permiso'},403);
    const created = await adminClient.auth.admin.createUser({email,password,email_confirm:true});
    if (created.error || !created.data.user) return reply({error:'No se pudo crear el usuario (comprueba si el correo ya está registrado)'},400);
    const id = created.data.user.id;
    const profile = await adminClient.from('profiles').insert({id,full_name:fullName,username:email,role,active:true,permissions,branch_id:branchId});
    if (profile.error) {
      await adminClient.auth.admin.deleteUser(id);
      return reply({error:'No se pudo guardar el perfil; se canceló el alta'},500);
    }
    console.info('keiko-admin-users created by',user.id,'target',id);
    return reply({ok:true,userId:id});
  } catch (error) {
    console.error('keiko-admin-users error',error);
    return reply({error:'No se pudo procesar la solicitud'},500);
  }
});
