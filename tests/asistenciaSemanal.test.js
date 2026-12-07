import test from 'node:test';
import assert from 'node:assert/strict';
import {fechaCaracas,semanaDe,diasMes,resumenAsistencia,pagoPeriodo} from '../src/lib/asistenciaSemanal.js';
test('día de Caracas y cambio de semana ISO',()=>{
 assert.equal(fechaCaracas('2026-12-07T03:59:59Z'),'2026-12-06');
 assert.equal(fechaCaracas('2026-12-07T04:00:00Z'),'2026-12-07');
 assert.equal(semanaDe('2026-12-06').period,'2026-S49');
 assert.equal(semanaDe('2026-12-07').period,'2026-S50');
 assert.equal(semanaDe('2027-01-01').period,'2026-S53');
});
test('duplicados en un día cuentan una vez y nuevo periodo conserva historial',()=>{
 const a=[{employeeId:'a',type:'entrada',at:'2026-12-06T14:00:00Z'},{employeeId:'a',type:'entrada',at:'2026-12-06T15:00:00Z'},{employeeId:'b',type:'entrada',at:'2026-12-06T15:00:00Z'}];
 assert.equal(resumenAsistencia(a,'a',semanaDe('2026-12-06').days,'2026-12-07').present,1);
 const next=resumenAsistencia(a,'a',semanaDe('2026-12-07').days,'2026-12-07');
 assert.equal(next.present,0);assert.equal(next.unmarked,0);
 assert.equal(resumenAsistencia(a,'a',diasMes('2026-12'),'2026-12-07').present,1);
 assert.equal(diasMes('2028-02').length,29);
});
test('nómina pagada es específica por empleado y semana',()=>{
 const records=[{employeeId:'a',period:'2026-S49'}];
 assert.equal(pagoPeriodo(records,'a','2026-S49'),records[0]);
 assert.equal(pagoPeriodo(records,'a','2026-S50'),undefined);
 assert.equal(pagoPeriodo(records,'b','2026-S49'),undefined);
});