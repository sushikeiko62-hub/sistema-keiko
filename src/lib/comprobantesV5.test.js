import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptPath,uploadReceipt,downloadReceipt,RECEIPT_BUCKET,MAX_RECEIPT_BYTES} from './comprobantesV5.js';
const owner={id:'owner-1',role:'owner',active:true};
const file={name:'factura.pdf',type:'application/pdf',size:100};
test('comprobante usa ruta opaca y rechaza rutas manipuladas',()=>{assert.equal(receiptPath(owner.id,'gasto-1',file,'token-1'),'owner-1/gasto-1/token-1.pdf');assert.throws(()=>receiptPath(owner.id,'../gasto',file,'token-1'));});
test('comprueba tamaño y tipo del archivo',()=>{for(const f of [{...file,size:0},{...file,size:MAX_RECEIPT_BYTES+1},{...file,type:'text/html'}])assert.throws(()=>receiptPath(owner.id,'gasto-1',f,'token-1'));});
test('upload privado sin sobrescritura y download autenticado',async()=>{const client={storage:{from(bucket){assert.equal(bucket,RECEIPT_BUCKET);return {upload:async(path,f,options)=>{assert.equal(options.upsert,false);assert.equal(path,'owner-1/gasto-1/token-1.pdf');return {error:null};},download:async()=>({data:'fake-blob',error:null})};}}};const r=await uploadReceipt(client,owner,'gasto-1',file,'token-1');assert.equal(r.name,file.name);assert.equal(await downloadReceipt(client,owner,r),'fake-blob');await assert.rejects(()=>uploadReceipt(client,{...owner,role:'cashier'},'gasto-1',file,'token-1'));await assert.rejects(()=>downloadReceipt(client,{...owner,active:false},r));});
