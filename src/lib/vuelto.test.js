import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularVuelto, descuentoCajaPorVuelto } from './vuelto.js';

test('avisa USD y Bs al entregar vuelto de un pago en divisas', () => {
  const v = calcularVuelto(12, 20, 300, 'Efectivo Bs');
  assert.deepEqual([v.montoUsd, v.montoBs, v.montoEntrega, v.monedaEntrega], [8, 2400, 2400, 'Bs']);
});
test('permite entregar 8 USD si eligen divisa', () => {
  const v = calcularVuelto(12, 20, 300, 'Efectivo USD');
  assert.equal(v.montoEntrega, 8);
  assert.equal(v.monedaEntrega, 'USD');
  assert.equal(v.requiereTasa, false);
});
test('pago móvil exige registro de referencia de devolución', () => {
  const v = calcularVuelto(12, 20, 300, 'Pago móvil');
  assert.equal(v.requiereReferencia, true);
  assert.equal(v.montoEntrega, 2400);
});
test('cobro exacto no requiere vuelto ni referencia', () => {
  const v = calcularVuelto(20, 20, 300, 'Pago móvil');
  assert.equal(v.montoUsd, 0);
  assert.equal(v.requiereReferencia, false);
});
test('cobro insuficiente conserva diferencia negativa', () => {
  const v = calcularVuelto(20, 10, 300);
  assert.equal(v.diferenciaUsd, -10);
  assert.equal(v.montoUsd, 0);
});
test('sin tasa verificada no inventa el equivalente Bs', () => {
  const v = calcularVuelto(10, 20, null, 'Efectivo USD');
  assert.equal(v.montoBs, null);
  assert.equal(v.montoEntrega, 10);
});
test('rechaza métodos y montos inválidos', () => {
  assert.throws(() => calcularVuelto(10, 20, 300, 'Zelle'));
  assert.throws(() => calcularVuelto(-10, 20, 300));
});
test('resta al efectivo el vuelto de su moneda, no los pago móviles', () => {
  assert.equal(descuentoCajaPorVuelto({change:{method:'Efectivo Bs',amountBs:1200,amountUsd:4}},'Bs'), 1200);
  assert.equal(descuentoCajaPorVuelto({change:{method:'Efectivo Bs',amountBs:1200,amountUsd:4}},'USD'), 0);
  assert.equal(descuentoCajaPorVuelto({change:{method:'Efectivo USD',amountBs:1200,amountUsd:4}},'USD'), 4);
  assert.equal(descuentoCajaPorVuelto({change:{method:'Pago móvil',amountBs:1200,amountUsd:4}},'Bs'), 0);
});
test('los pagos anteriores al campo change siguen contabilizados', () => {
  assert.equal(descuentoCajaPorVuelto({payments:[{changeBs:300,cashImpactBs:700}]},'Bs'),0);
});
