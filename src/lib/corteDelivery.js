// Calendario de liquidación de repartidores (fecha civil de Venezuela).
// El corte es inclusivo; los pendientes anteriores no se pierden.
export function fechaVenezuela(value=new Date()){
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return null;
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const get=t=>parts.find(p=>p.type===t)?.value;
 return [get('year'),get('month'),get('day')].join('-');
}
export function desplazarFecha(day,days){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return null;
 const d=new Date(day+'T12:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==day)return null;
 d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
export function corteDelivery(orders,{driverId,currency,cutoff,branchId}){
 const start=desplazarFecha(cutoff,-2);
 const result={start,cutoff,period:[],overdue:[],eligible:[],blocked:[],missingDate:[],paid:[],totalCents:0};
 if(!start||!driverId||!branchId||!['USD','VES'].includes(currency))return result;
 const seen=new Set();
 for(const o of orders){
  if(!o.id||seen.has(o.id)||o.origin!=='delivery'||o.driverId!==driverId||o.driverCurrency!==currency||o.branchId!==branchId||o.deliveryStatus!=='delivered')continue;
  seen.add(o.id);
  const day=o.deliveredAt?fechaVenezuela(o.deliveredAt):null;
  if(o.settled){const paidDay=o.settledAt?fechaVenezuela(o.settledAt):null;if(paidDay&&paidDay>=start&&paidDay<=cutoff)result.paid.push(o);continue;}
  if(!day){result.missingDate.push(o);continue;}if(day>cutoff)continue;
  if(Number(o.cashUsdCents||0)>Number(o.receivedCents||0)){result.blocked.push(o);continue;}
  if(!Number.isSafeInteger(o.driverFeeCents)||o.driverFeeCents<=0)continue;
  (day<start?result.overdue:result.period).push(o);
  result.eligible.push(o);result.totalCents+=o.driverFeeCents;
 }
 return result;
}
