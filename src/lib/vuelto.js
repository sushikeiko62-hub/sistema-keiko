import {redondearBs,tasaOperativaBs} from './redondeoBs.js';
/** Calculadora de cambio: los importes recibidos son USD equivalentes.
 * La tasa comercial configurada utiliza la referencia EUR/BCV del sistema.
 * Cualquier pago móvil de devolución se realiza fuera del POS y se registra manualmente.
 */
export const METODOS_VUELTO = ['Efectivo Bs', 'Efectivo USD', 'Pago móvil'];
const cents = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export function calcularVuelto(totalUsd, recibidoUsd, tasa, metodo = 'Efectivo Bs') {
  const total = Number(totalUsd), recibido = Number(recibidoUsd), rate = tasaOperativaBs(tasa);
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(recibido) || recibido < 0) {
    throw Error('Montos del cobro inválidos');
  }
  if (!METODOS_VUELTO.includes(metodo)) throw Error('Forma de entregar vuelto inválida');
  const diferencia = cents(recibido - total);
  const montoUsd = Math.max(0, diferencia);
  const tasaValida = Number.isFinite(rate) && rate > 0;
  return {
    diferenciaUsd: diferencia,
    montoUsd,
    montoBs: tasaValida ? redondearBs(montoUsd * rate) : null,
    metodo,
    requiereTasa: montoUsd > 0 && metodo !== 'Efectivo USD',
    requiereReferencia: montoUsd > 0 && metodo === 'Pago móvil',
    monedaEntrega: metodo === 'Efectivo USD' ? 'USD' : 'Bs',
    montoEntrega: metodo === 'Efectivo USD' ? montoUsd : tasaValida ? redondearBs(montoUsd * rate) : null
  };
}
/** Para órdenes nuevas, el vuelto se guarda aparte de los impactos brutos de cobro.
 * Las órdenes históricas sin "change" conservan su cashImpact ya neto.
 */
export function descuentoCajaPorVuelto(order, moneda) {
  const cambio = order?.change;
  if (!cambio || Number(cambio.amountUsd || 0) <= 0) return 0;
  if (moneda === 'Bs' && cambio.method === 'Efectivo Bs') return Number(cambio.amountBs || 0);
  if (moneda === 'USD' && cambio.method === 'Efectivo USD') return Number(cambio.amountUsd || 0);
  return 0;
}
