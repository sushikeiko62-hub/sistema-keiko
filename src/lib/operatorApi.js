/** Comandos transaccionales: usuario, rol y sucursal se verifican en PostgreSQL. */
import { withApproval } from './managerApproval';
import { supabase, supabaseUrl, supabasePublishableKey } from './supabase';

export async function executeOperation(action, data = {}, requestId = crypto.randomUUID(), client = supabase) {
  if (!client) throw Error('Supabase no configurado.');
  const rpcName = ['employee_register','employee_set_active','employee_link_driver','attendance_mark','employee_purchase','payroll_run','payroll_run_v5'].includes(action) ? 'keiko_employee_operate' : 'keiko_operate';
  const { data: result, error } = await client.rpc(rpcName, {
    p_action: action, p_data: data, p_request_id: requestId
  });
  if (error) throw Object.assign(Error(error.message), {code:error.code, status:error.status});
  return result;
}

/** Autoriza exclusivamente una operación con la identidad comprobada del autorizador. */
export async function executeWithManager(email, password, action, data = {}) {
  if (!supabaseUrl || !supabasePublishableKey) throw Error('Nube no configurada');
  return withApproval({url:supabaseUrl,key:supabasePublishableKey,email,password},async(call,id)=>{
    const profiles=await call('/rest/v1/profiles?select=role,active,permissions&id=eq.'+encodeURIComponent(id));
    const profile=profiles[0];
    const needed={set_discount_v5:'sales_discount',cancel_order:'sales_cancel',edit_order:'sales_edit'}[action];
    if(!profile?.active || (profile.role!=='owner' && !(needed&&(profile.permissions||[]).includes(needed))))throw Error('La cuenta no tiene permiso para autorizar esta operación');
    const rpc=action==='employee_purchase'?'keiko_employee_operate':'keiko_operate';
    return call('/rest/v1/rpc/'+rpc,{method:'POST',body:JSON.stringify({p_action:action,p_data:data,p_request_id:crypto.randomUUID()})});
  });
}
