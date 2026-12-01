/** Servicios transaccionales de Keiko. Nunca guardar cobros en localStorage. */
import { supabase } from './supabase';
function client() { if (!supabase) throw new Error('Supabase no configurado: revisa .env.local'); return supabase; }
function unwrap(result) { if (result.error) throw result.error; return result.data; }
/** Requiere sesión Supabase Auth y perfil owner/manager. */
export async function ajustarInventario(ingredientId, delta, reason) {
  return unwrap(await client().rpc('adjust_inventory', { p_ingredient: ingredientId, p_delta: delta, p_reason: reason }));
}
/** Cobro completo en una única transacción. No admite pagos parciales todavía. */
export async function cobrarPedido({ orderId, method, currency, amount, exchangeRate = null, reference = null }) {
  return unwrap(await client().rpc('pay_order', {
    p_order: orderId, p_method: method, p_currency: currency,
    p_amount: amount, p_rate: exchangeRate, p_reference: reference
  }));
}
/** Consultas autorizadas por RLS. */
export async function listarPedidos() {
  return unwrap(await client().from('orders').select('id,order_number,status,payment_status,created_at').order('created_at',{ ascending:false }).limit(100));
}
