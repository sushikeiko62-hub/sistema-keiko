import test from 'node:test';
import assert from 'node:assert/strict';
import { needsFullCloudSnapshot } from '../src/lib/pollSnapshot.js';

const base = {revision:8,workSession:{userId:'u',branchId:'central'},deliveryDrivers:[{id:'d',branchId:'central'}]};

test('no descarga snapshot de 1.8 MB cuando nada cambia',()=>{
  assert.equal(needsFullCloudSnapshot(base,8,base.workSession,base.deliveryDrivers),false);
});

test('actualiza caja y cocina si cambia la revision',()=>{
  assert.equal(needsFullCloudSnapshot({...base,revision:9},8,base.workSession,base.deliveryDrivers),true);
});

test('actualiza sesion de sucursal aunque revision POS sea igual',()=>{
  assert.equal(needsFullCloudSnapshot({...base,workSession:{branchId:'otra'}},8,base.workSession,base.deliveryDrivers),true);
});

test('actualiza repartidores aunque revision POS sea igual',()=>{
  assert.equal(needsFullCloudSnapshot({...base,deliveryDrivers:[]},8,base.workSession,base.deliveryDrivers),true);
});

test('respuesta invalida nunca bloquea actualizaciones',()=>{
  assert.equal(needsFullCloudSnapshot(null,8,base.workSession,base.deliveryDrivers),true);
  assert.equal(needsFullCloudSnapshot({revision:'invalida'},8,base.workSession,base.deliveryDrivers),true);
});
