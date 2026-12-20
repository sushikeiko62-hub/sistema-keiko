// Una cuenta permanece abierta hasta el cobro, aunque cocina ya haya preparado sus tandas.
export const isOpenService=o=>o?.service===true&&o.status==='pending'&&!o.paidAt;
export const canChargeService=o=>isOpenService(o)&&Array.isArray(o.serviceBatches)&&o.serviceBatches.length>0&&o.serviceBatches.every(b=>b.status==='delivered');
export function serviceRows(orders=[]){
 return orders.flatMap(o=>isOpenService(o)?(o.serviceBatches||[]).map(b=>({
  ...o,...b,id:o.id+'-'+b.id,orderId:o.id,batchId:b.id,
  createdAt:b.createdAt||o.createdAt||new Date(0).toISOString(),
  discountPercent:0,customerFeeCents:0,
  items:(o.items||[]).filter(i=>i.batchId===b.id)
 })):o?.service===true?[]:[o]);
}
export function batchStatusLabel(s){return ({pending:'Por enviar',approved:'En cocina',preparing:'Preparando',ready:'Listo',delivered:'Entregado'})[s]||s;}
export const serviceCart=items=>items.map(i=>({productId:i.productId,qty:i.qty,note:i.note||''}));
// Cocina recibe tandas confirmadas sin exigir el pago de la cuenta.
export const kitchenRows=(orders=[],branchId='central')=>serviceRows(orders).filter(o=>(o.branchId||'central')===branchId&&(!o.batchId||o.status!=='pending'));
