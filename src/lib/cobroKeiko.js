import {redondearBs,tasaOperativaBs,REGLA_BS} from './redondeoBs.js';
const bsMethods=['Punto de venta','Pago móvil','Transferencia','Efectivo Bs'];
const methods=[...bsMethods,'Efectivo USD','Zelle','Zinli'];
const cents=n=>Math.round((Number(n)+Number.EPSILON)*100);
export function calcularCobroKeiko(rows,rate,totalUsd,verified){
 const total=cents(totalUsd),r=tasaOperativaBs(rate);
 if(!Number.isSafeInteger(total)||total<0)throw Error('Total inválido');
 const clean=rows.filter(x=>Number(x.amountEntered)>0).map(x=>{
  if(!methods.includes(x.method)||!Number.isFinite(Number(x.amountEntered)))throw Error('Pago inválido');
  if(x.method==='Pago móvil'&&!/^\d{4}$/.test(String(x.reference||'').trim()))throw Error('Pago móvil: introduce los cuatro últimos dígitos de la referencia.');
  const bs=bsMethods.includes(x.method),raw=Number(x.amountEntered);
  if(bs&&(!verified||!r))throw Error('Tasa euro BCV no disponible');
  const amount=bs?redondearBs(raw):cents(raw);
  if(amount<=0||!Number.isSafeInteger(amount))throw Error('Importe recibido inválido tras redondear');
  return {...x,bs,raw,amount};
 });
 if(total===0&&clean.length)throw Error('Un pedido gratuito no admite cobros.');
 if(total>0&&!clean.length)throw Error('El monto recibido no cubre el total del pedido.');
 const sum=(items,field)=>items.reduce((n,x)=>n+x[field],0);
 const usd=clean.filter(x=>!x.bs),bol=clean.filter(x=>x.bs);
 const U=sum(usd,'amount'),B=sum(bol,'amount'),Uc=sum(usd.filter(x=>x.method==='Efectivo USD'),'amount'),Bc=sum(bol.filter(x=>x.method==='Efectivo Bs'),'amount');
 let changeU=0,changeB=0,dueB=0;
 if(!bol.length){
  changeU=U-total;
  if(changeU<0)throw Error('El monto recibido no cubre el total del pedido.');
  if(changeU>Uc)throw Error('El exceso no puede devolverse con el efectivo recibido.');
 }else{
  const due=x=>redondearBs((total-U+x)*r/100);
  let lo=Math.max(0,U-total),hi=Uc;
  if(lo>hi||due(hi)<B-Bc)throw Error('El exceso no puede devolverse con el efectivo recibido.');
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(due(mid)>=B-Bc)hi=mid;else lo=mid+1;}
  changeU=lo;dueB=due(changeU);
  if(dueB>B)throw Error('El monto no cubre el pedido redondeado o el pago mixto requiere ajustar sus importes.');
  changeB=B-dueB;
  if(changeB>Bc)throw Error('El vuelto supera el efectivo recibido.');
 }
 let ru=changeU,rb=changeB,remainingBsUsd=total-U+changeU,remainingBs=dueB;
 const payments=clean.map(x=>{
  let change=0,applied;
  if(x.method==='Efectivo USD'){change=Math.min(x.amount,ru);ru-=change;}
  if(x.method==='Efectivo Bs'){change=Math.min(x.amount,rb);rb-=change;}
  const net=x.amount-change;
  if(x.bs){applied=remainingBs===0?0:Math.min(remainingBsUsd,Math.round(net*remainingBsUsd/remainingBs));remainingBs-=net;remainingBsUsd-=applied;}
  else applied=net;
  return {id:x.id,method:x.method,reference:String(x.reference||'').trim(),currency:x.bs?'Bs':'USD',amountEntered:x.bs?x.amount:x.amount/100,amountUsd:applied/100,changeUsd:x.bs?0:change/100,changeBs:x.bs?change:0,cashImpactBs:x.method==='Efectivo Bs'?net:0,cashImpactUsd:x.method==='Efectivo USD'?net/100:0,...(x.bs?{roundingRule:REGLA_BS,originalAmountBs:x.raw,roundingInputBs:Math.round((x.amount-x.raw)*100)/100}: {})};
 });
 if(remainingBsUsd!==0&&bol.length)throw Error('Error al distribuir el pago');
 return {payments,totalReceivedUsd:(U+(r?B*100/r:0))/100,rounding:{rule:REGLA_BS,chargeBs:dueB,originalChargeBs:bol.length?(total-U+changeU)*r/100:0,adjustmentBs:bol.length?Math.round((dueB-(total-U+changeU)*r/100)*100)/100:0},changeBs:changeB,changeUsd:changeU/100};
}
