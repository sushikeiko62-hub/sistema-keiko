import {redondearBs} from './redondeoBs.js';
/** Operaciones puras para conciliación de efectivo por turno. */
export function balanceTurno(session,orders=[],branchId='central') {
 if(!session)return {bs:0,usd:0};
 const paid=orders.filter(o=>o.paidAt&&o.paidAt>=session.openedAt&&o.branchId===branchId).flatMap(o=>o.payments||[]);
 const movements=session.movements||[];
 const delta=currency=>movements.filter(m=>m.currency===currency).reduce((sum,m)=>sum+(m.type==='in'?1:-1)*Number(m.amount||0),0);
 return {
  bs:Number((Number(session.openingBs||0)+paid.reduce((sum,p)=>sum+Number(p.cashImpactBs||0),0)+delta('Bs')).toFixed(2)),
  usd:Number((Number(session.openingUsd||0)+paid.reduce((sum,p)=>sum+Number(p.cashImpactUsd||0),0)+delta('USD')).toFixed(2))
 };
}
export function validarDivisas({kind,usd,rate,person},balance){
 const amountUsd=Number(usd),r=Number(rate);
 if(!['buy','sell'].includes(kind)||!Number.isFinite(amountUsd)||amountUsd<=0||Math.round(amountUsd*100)/100!==amountUsd||!Number.isFinite(r)||r<=0||r>1000000||Math.round(r*10000)/10000!==r||typeof person!=='string'||person.trim().length<2)
  return {ok:false,reason:'Datos inválidos'};
 const bs=redondearBs(amountUsd*r);
 if(kind==='buy'&&bs>balance.bs+0.001 || kind==='sell'&&amountUsd>balance.usd+0.001)
  return {ok:false,reason:'Saldo insuficiente',bs,usd:amountUsd,rate:r};
 return {ok:true,bs,usd:amountUsd,rate:r};
}

/** Resultado estimado realizado: FIFO por sucursal, solo USD adquiridos en operaciones registradas.
 * Los dólares de ventas del restaurante u otros orígenes carecen de costo FX: no inventarlo.
 */
export function resultadoDivisas(trades=[]){
 const lots=new Map(),rows=[];let profitBs=0,lossBs=0,profitUsd=0,lossUsd=0,unmatchedUsd=0;
 for(const t of [...trades].sort((a,b)=>String(a.at||'').localeCompare(String(b.at||''))||String(a.id||'').localeCompare(String(b.id||'')))){
  const usd=Number(t.usd),bs=Number(t.bs),key=t.branchId||'central';if(!(usd>0&&bs>0&&Number.isFinite(usd)&&Number.isFinite(bs)))continue;
  const queue=lots.get(key)||[];lots.set(key,queue);
  if(t.kind==='buy'){queue.push({remaining:usd,cost:bs/usd});continue;}
  if(t.kind!=='sell')continue;
  let remaining=usd,cost=0;while(remaining>1e-8&&queue.length){const lot=queue[0],take=Math.min(remaining,lot.remaining);remaining-=take;lot.remaining-=take;cost+=take*lot.cost;if(lot.remaining<1e-8)queue.shift();}
  const matched=Math.max(0,usd-remaining),resultBs=matched*bs/usd-cost,rate=Number(t.bsPerUsd)||bs/usd,resultUsd=resultBs/rate;
  if(resultBs>0){profitBs+=resultBs;profitUsd+=resultUsd;}else{lossBs-=resultBs;lossUsd-=resultUsd;}
  unmatchedUsd+=Math.max(0,remaining);rows.push({id:t.id,matchedUsd:matched,unmatchedUsd:Math.max(0,remaining),resultBs,resultUsd});
 }
 return {profitBs,lossBs,profitUsd,lossUsd,unmatchedUsd,rows};
}
