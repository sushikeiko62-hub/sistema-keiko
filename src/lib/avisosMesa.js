/** Avisos del punto de venta para pedidos de mesa enviados por QR.
 * La orden se genera en Supabase; esta lógica no crea ni cobra pedidos.
 */
import {serviceRows} from './servicioMesa.js';
export function ordenesMesaPendientes(orders = [], branchId = 'central') {
  return serviceRows(orders).filter(order => (order.service===true?order.source==='qr':order.origin === 'mesa') && order.status === 'pending'
    && (order.branchId || 'central') === branchId);
}
export function detectarNuevosPedidosMesa(orders = [], vistos = new Set(), branchId = 'central') {
  return ordenesMesaPendientes(orders, branchId).filter(order => !vistos.has(order.id));
}
/** Alerta original de tres pulsos graves, sin archivos externos. */
export function sonarAvisoPedido(contexto) {
  if (!contexto || contexto.state !== 'running' || typeof contexto.createOscillator !== 'function') return false;
  const inicio = contexto.currentTime + .03;
  for (const [i, frecuencia] of [440, 440, 587].entries()) {
    const osc = contexto.createOscillator();
    const volumen = contexto.createGain();
    const t = inicio + i * .23;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(frecuencia, t);
    volumen.gain.setValueAtTime(.0001, t);
    volumen.gain.exponentialRampToValueAtTime(.18, t + .025);
    volumen.gain.exponentialRampToValueAtTime(.0001, t + .20);
    osc.connect(volumen);
    volumen.connect(contexto.destination);
    osc.start(t);
    osc.stop(t + .21);
  }
  return true;
}

/** Un contexto para toda la página. El primer gesto normal desbloquea el audio. */
export function crearAvisador({crearContexto, sonar = sonarAvisoPedido} = {}) {
  let contexto = null, pendiente = false;
  const obtener = () => {
    if (!contexto || contexto.state === 'closed') contexto = crearContexto?.() || null;
    return contexto;
  };
  const reproducir = () => {
    if (contexto?.state !== 'running') return false;
    if (sonar(contexto)) { pendiente = false; return true; }
    return false;
  };
  const desbloquear = async () => {
    try {
      const ctx = obtener();
      if (!ctx) return false;
      if (ctx.state !== 'running') await ctx.resume();
      if (pendiente) reproducir();
      return ctx.state === 'running';
    } catch { return false; }
  };
  return {
    avisar() { pendiente = true; return reproducir(); },
    desbloquear,
    async probar() { if (!(await desbloquear())) return false; pendiente = true; return reproducir(); },
    limpiar() { pendiente = false; }
  };
}
export const avisadorMesa = crearAvisador({crearContexto: () => {
  if (typeof window === 'undefined') return null;
  const Audio = window.AudioContext || window.webkitAudioContext;
  return Audio ? new Audio() : null;
}});
