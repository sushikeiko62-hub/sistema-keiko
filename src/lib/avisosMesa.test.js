import test from 'node:test';
import assert from 'node:assert/strict';
import { ordenesMesaPendientes, detectarNuevosPedidosMesa, sonarAvisoPedido, crearAvisador } from './avisosMesa.js';

const pedidos = [
  {id:'qr-1',origin:'mesa',status:'pending',branchId:'central'},
  {id:'qr-2',origin:'mesa',status:'pending',branchId:'central'},
  {id:'caja-1',origin:'local',status:'pending',branchId:'central'},
  {id:'qr-pagado',origin:'mesa',status:'approved',branchId:'central'},
  {id:'otra-sede',origin:'mesa',status:'pending',branchId:'norte'}
];
test('el aviso incluye solo QR pendientes de la sucursal',()=> {
  assert.deepEqual(ordenesMesaPendientes(pedidos).map(o=>o.id),['qr-1','qr-2']);
});
test('no anuncia pedidos ya vistos',()=> {
  assert.deepEqual(detectarNuevosPedidosMesa(pedidos,new Set(['qr-1'])).map(o=>o.id),['qr-2']);
});
test('un pedido nuevo vuelve a avisar al cambiar de revisión',()=> {
  const vistos=new Set(['qr-1','qr-2']);
  assert.deepEqual(detectarNuevosPedidosMesa([...pedidos,{id:'qr-3',origin:'mesa',status:'pending',branchId:'central'}],vistos).map(o=>o.id),['qr-3']);
});
test('no anuncia pedidos pagados ni cancelados',()=> {
  assert.deepEqual(detectarNuevosPedidosMesa([{id:'1',origin:'mesa',status:'cancelled'},{id:'2',origin:'mesa',status:'ready'}]),[]);
});
test('sin audio disponible no lanza error',()=> assert.equal(sonarAvisoPedido(null),false));

test('audio pendiente se reproduce en el primer gesto normal y sigue activo',async()=>{
  const ctx={state:'suspended',async resume(){this.state='running';}};
  let sonidos=0,contextos=0;
  const avisador=crearAvisador({crearContexto:()=>{contextos++;return ctx;},sonar:()=>{sonidos++;return true;}});
  assert.equal(avisador.avisar(),false);
  assert.equal(sonidos,0);
  assert.equal(await avisador.desbloquear(),true);
  assert.equal(sonidos,1);
  assert.equal(avisador.avisar(),true);
  assert.equal(sonidos,2);
  await avisador.desbloquear();
  assert.equal(sonidos,2);
  assert.equal(contextos,1);
});
test('audio bloqueado vuelve a intentarse y limpiar descarta alertas pendientes',async()=>{
  const ctx={state:'suspended',async resume(){throw Error('blocked');}};
  let sonidos=0;
  const avisador=crearAvisador({crearContexto:()=>ctx,sonar:()=>{sonidos++;return true;}});
  avisador.avisar();
  assert.equal(await avisador.desbloquear(),false);
  avisador.limpiar();
  ctx.state='running';
  await avisador.desbloquear();
  assert.equal(sonidos,0);
  assert.equal(await avisador.probar(),true);
  assert.equal(sonidos,1);
});
test('nuevo tono utiliza tres pulsos graves distintos del tono anterior',()=>{
  const frecuencias=[],tipos=[];
  const ctx={state:'running',currentTime:0,destination:{},createOscillator(){return {set type(v){tipos.push(v);},frequency:{setValueAtTime(v){frecuencias.push(v);}},connect(){},start(){},stop(){}};},createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}};
  assert.equal(sonarAvisoPedido(ctx),true);
  assert.deepEqual(frecuencias,[440,440,587]);
  assert.deepEqual(tipos,['triangle','triangle','triangle']);
});
