/** Avisos del punto de venta para pedidos de mesa enviados por QR.
 * La orden se genera en Supabase; esta lógica no crea ni cobra pedidos.
 */
export function ordenesMesaPendientes(orders = [], branchId = 'central') {
  return orders.filter(order => order.origin === 'mesa' && order.status === 'pending'
    && (order.branchId || 'central') === branchId);
}
export function detectarNuevosPedidosMesa(orders = [], vistos = new Set(), branchId = 'central') {
  return ordenesMesaPendientes(orders, branchId).filter(order => !vistos.has(order.id));
}
/** Aviso acústico original de dos tonos, sin archivo ni dependencias externas.
 * El navegador solo permite reproducirlo tras pulsar «Activar sonido».
 */
export function sonarAvisoPedido(contexto) {
  if (!contexto || typeof contexto.createOscillator !== 'function') return false;
  if (contexto.state === 'suspended') contexto.resume().catch(() => {});
  const inicio = contexto.currentTime + .03;
  for (const [i, frecuencia] of [784, 1047].entries()) {
    const osc = contexto.createOscillator();
    const volumen = contexto.createGain();
    const t = inicio + i * .19;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frecuencia, t);
    volumen.gain.setValueAtTime(0.0001, t);
    volumen.gain.exponentialRampToValueAtTime(.13, t + .025);
    volumen.gain.exponentialRampToValueAtTime(.0001, t + .16);
    osc.connect(volumen);
    volumen.connect(contexto.destination);
    osc.start(t);
    osc.stop(t + .17);
  }
  return true;
}
