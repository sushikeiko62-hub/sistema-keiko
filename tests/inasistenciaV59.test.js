import test from 'node:test';
import assert from 'node:assert/strict';
import {resumenAsistencia,semanaDe,diasMes} from '../src/lib/asistenciaSemanal.js';
test('inasistencia explícita usa la fecha elegida y no se confunde con un día sin registro',()=>{
 const rows=[{employeeId:'a',type:'inasistencia',day:'2026-12-01',at:'2026-12-07T12:00:00Z'},{employeeId:'a',type:'entrada',at:'2026-12-02T12:00:00Z'}];
 const summary=resumenAsistencia(rows,'a',semanaDe('2026-12-01').days,'2026-12-07');
 assert.equal(summary.absent,1);assert.equal(summary.present,1);assert.equal(summary.unmarked,5);
 assert.equal(resumenAsistencia(rows,'a',diasMes('2026-12'),'2026-12-07').absent,1);
 assert.equal(resumenAsistencia(rows,'a',semanaDe('2026-12-07').days,'2026-12-07').absent,0);
});