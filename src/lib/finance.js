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
