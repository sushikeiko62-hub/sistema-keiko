/** Cliente Supabase. Solo se usan claves públicas en el navegador. */
import {createClient} from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
export const supabase=url&&key?createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
export async function iniciarSesion(email,password){
 if(!supabase)throw Error('Falta configurar Supabase en el despliegue.');
 const {data,error}=await supabase.auth.signInWithPassword({email,password});
 if(error)throw error;
 const {data:profile,error:profileError}=await supabase.from('profiles').select('id,full_name,role,active').eq('id',data.user.id).single();
 if(profileError||!profile?.active){await supabase.auth.signOut();throw Error('Cuenta sin perfil activo.');}
 return profile;
}
export async function cerrarSesion(){if(supabase)await supabase.auth.signOut();}
export async function leerEstadoPropietario(){
 if(!supabase)throw Error('Supabase sin configurar');
 const {data,error}=await supabase.from('keiko_app_state').select('payload,revision').eq('id','primary').maybeSingle();
 if(error)throw error;
 return data;
}
export async function guardarEstadoPropietario(payload,revision){
 if(!supabase)throw Error('Supabase sin configurar');
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)throw Error('Debes iniciar sesión');
 // Control de revisión optimista: evita sobrescribir cambios concurrentes.
 if(revision==null){
  const {data,error}=await supabase.from('keiko_app_state').insert({id:'primary',payload,revision:1,updated_by:user.id}).select('revision').single();
  if(error)throw error;return data.revision;
 }
 const {data,error}=await supabase.from('keiko_app_state').update({payload,revision:revision+1,updated_by:user.id,updated_at:new Date().toISOString()}).eq('id','primary').eq('revision',revision).select('revision').maybeSingle();
 if(error)throw error;
 if(!data)throw Error('Otro equipo modificó los datos. Recarga antes de guardar.');
 return data.revision;
}
