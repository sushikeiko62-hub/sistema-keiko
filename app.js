// Cliente público: nunca incluir claves secretas o service_role.
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
const supabase=createClient('https://apekmmorbzuljdhyqzhw.supabase.co','sb_publishable_QIkzng7PWHpkqKnDGc5Www_h0bwK2ZS');
const $=id=>document.getElementById(id);
const login=$('login'),dashboard=$('dashboard'),content=$('content');
async function refresh(){
 const {data:{user},error}=await supabase.auth.getUser();
 if(error||!user){login.hidden=false;dashboard.hidden=true;return}
 const {data:profile}=await supabase.from('profiles').select('full_name,role,active').eq('id',user.id).maybeSingle();
 if(!profile?.active){await supabase.auth.signOut();login.hidden=false;dashboard.hidden=true;$('loginError').textContent='Usuario sin perfil activo. Contacta al administrador.';return}
 login.hidden=true;dashboard.hidden=false;$('welcome').textContent='Keiko · '+(profile.full_name||profile.role);await show('products');
}
async function show(view){
 content.replaceChildren();$('message').textContent='';
 const sources={products:['products','name,price_usd,active'],orders:['orders','order_number,status,payment_status,channel'],tables:['tables','label,active']};
 const [table,columns]=sources[view];const {data,error}=await supabase.from(table).select(columns).limit(50);
 if(error){$('message').textContent='Error al consultar: '+error.message;return}
 if(!data?.length){$('message').textContent='No hay registros todavía.';return}
 for(const item of data){const el=document.createElement('div');el.className='item';
 const a=document.createElement('span'),b=document.createElement('span');
 if(view==='products'){a.textContent=item.name;b.textContent='$'+Number(item.price_usd).toFixed(2)}
 if(view==='orders'){a.textContent='Pedido #'+item.order_number;b.textContent=item.status+' · '+item.payment_status}
 if(view==='tables'){a.textContent=item.label;b.textContent=item.active?'Activa':'Inactiva'}
 el.append(a,b);content.append(el)}
}
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();$('loginError').textContent='';const {error}=await supabase.auth.signInWithPassword({email:$('email').value,password:$('password').value});if(error){$('loginError').textContent=error.message;return}await refresh()});
$('logout').addEventListener('click',async()=>{await supabase.auth.signOut();await refresh()});
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.view)));
refresh();