import test from 'node:test';import assert from 'node:assert/strict';import {fechaVenezuela,desplazarFecha,corteDelivery} from './corteDelivery.js';
const base={origin:'delivery',driverId:'d',branchId:'central',driverCurrency:'VES',deliveryStatus:'delivered',driverFeeCents:1500};
const mk=(id,date,patch={})=>({...base,id,deliveredAt:date+'T12:00:00Z',...patch});
const args={driverId:'d',branchId:'central',currency:'VES',cutoff:'2026-12-06'};
test('fecha civil de Venezuela y corte de tres días inclusivo',()=>{assert.equal(fechaVenezuela('2026-12-07T02:00:00Z'),'2026-12-06');assert.equal(desplazarFecha('2026-12-06',-2),'2026-12-04');assert.equal(desplazarFecha('2026-02-30',-2),null);});
test('corte conserva atrasos, no duplica, excluye pagos y otras sedes',()=>{
 const r=corteDelivery([mk('old','2026-12-03'),mk('a','2026-12-04'),mk('b','2026-12-06'),mk('b','2026-12-06'),mk('future','2026-12-07'),mk('paid','2026-12-05',{settled:true,settledAt:'2026-12-06T12:00:00Z'}),mk('other','2026-12-05',{branchId:'other'}),mk('blocked','2026-12-05',{cashUsdCents:100,receivedCents:0}),mk('unknown','2026-12-05',{deliveredAt:null}),mk('employee','2026-12-05',{origin:'local'})],args);
 assert.deepEqual(r.period.map(o=>o.id),['a','b']);assert.deepEqual(r.overdue.map(o=>o.id),['old']);assert.equal(r.totalCents,4500);assert.equal(r.paid.length,1);assert.equal(r.blocked.length,1);assert.equal(r.missingDate.length,1);
});
