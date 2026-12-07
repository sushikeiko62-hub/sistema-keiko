import test from 'node:test';
import assert from 'node:assert/strict';
import {balanceTurno,validarDivisas} from '../src/lib/finance.js';
import {obtenerTasaBCV,hayTasaVerificada} from '../src/servicios/tasaBCV.js';
test('cuadra efectivo real, apertura, venta y dos movimientos',()=>{
 const s={openedAt:'2026-12-02T09:00:00Z',openingBs:1000,openingUsd:20,movements:[{currency:'Bs',type:'out',amount:350},{currency:'USD',type:'in',amount:1}]};
 const orders=[{paidAt:'2026-12-02T09:05:00Z',branchId:'central',payments:[{cashImpactBs:400,cashImpactUsd:5}]}];
 assert.deepEqual(balanceTurno(s,orders),{bs:1050,usd:26});
});
test('no deja comprar dólares con bolívares insuficientes',()=>{
 assert.equal(validarDivisas({kind:'buy',usd:10,rate:100,person:'Proveedor'}, {bs:999,usd:0}).ok,false);
});
test('no deja vender dólares sin saldo',()=>{
 assert.equal(validarDivisas({kind:'sell',usd:10,rate:100,person:'Proveedor'}, {bs:10000,usd:9}).ok,false);
});
test('diferencia tasa propia de compra de dólares',()=>{
 assert.deepEqual(validarDivisas({kind:'buy',usd:5,rate:150,person:'Proveedor'}, {bs:1000,usd:0}),{ok:true,bs:750,usd:5,rate:150});
});
test('tasa USD sin marca EUR no es válida',()=>{
 assert.equal(hayTasaVerificada({bsPerUsd:100,bcvRateMeta:{fuente:'bcv',consultadoEn:'2026-12-01T00:00:00Z'}}),false);
});
test('servicio recupera la cotización EUR y no USD',async()=>{
 const orig=globalThis.fetch;
 globalThis.fetch=async()=>({ok:true,json:async()=>({EUR:200,USD:170,effective_date:'2026-12-02',updated_at:'2026-12-02T08:00:00Z'})});
 try {const v=await obtenerTasaBCV();assert.equal(v.bsPerUsd,200);assert.equal(v.meta.moneda,'EUR');assert.equal(hayTasaVerificada({bsPerUsd:v.bsPerUsd,bcvRateMeta:v.meta}),true);}
 finally {globalThis.fetch=orig;}
});

test('fallback BCV consulta euros y nunca dólares', async () => {
 const original=globalThis.fetch;
 const urls=[];
 globalThis.fetch=async (url)=>{
  urls.push(url);
  if(url.includes('bcv.today')) throw Error('Proveedor principal caído');
  return {ok:true,json:async()=>({moneda:'EUR',promedio:235.55,fechaActualizacion:'2026-12-02T09:00:00Z'})};
 };
 try {
  const result=await obtenerTasaBCV();
  assert.equal(result.bsPerUsd,236);
  assert.equal(result.meta.tasaOriginal,235.55);
  assert.equal(result.meta.moneda,'EUR');
  assert.deepEqual(urls,[
   'https://bcv.today/api/v1/rate.json',
   'https://ve.dolarapi.com/v1/euros/oficial'
  ]);
 } finally {globalThis.fetch=original;}
});
test('rechaza una respuesta USD presentada como fallback euro', async () => {
 const original=globalThis.fetch;
 globalThis.fetch=async (url)=>url.includes('bcv.today')
  ? {ok:false,status:503}
  : {ok:true,json:async()=>({moneda:'USD',promedio:200,fechaActualizacion:'2026-12-02T09:00:00Z'})};
 try {
  await assert.rejects(obtenerTasaBCV(),/No se pudo consultar la tasa BCV/);
 } finally {globalThis.fetch=original;}
});
