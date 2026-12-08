import {redondearCentimosBs,tasaOperativaBs} from './redondeoBs.js';
import {deliveryPayrollPeople} from './personalDeliveryV510.js';
import {fechaCaracas} from './asistenciaSemanal.js';
import {registrarAdelanto,calcularNominaEmpleado,configurarRemuneracion} from './reglasV5.js';
function check(ok,msg){if(!ok)throw Error(msg);}
function authorize(actor){check(actor?.active&&actor.role==='owner','Solo el dueño autoriza nómina y adelantos');}
function cashOut(state,branch,amount,method,actor,id,at,reason){
 const currency=method==='Efectivo Bs'?'Bs':method==='Efectivo USD'?'USD':null;
 if(!currency||!amount)return;
 const s=(state.sessions||[]).find(x=>!x.closedAt&&x.branchId===branch);
 check(s,'Caja abierta requerida');
 const field=currency==='Bs'?'cashImpactBs':'cashImpactUsd';
 const balance=Math.round((Number(currency==='Bs'?s.openingBs:s.openingUsd||0)+state.orders.filter(o=>o.branchId===branch&&o.paidAt&&o.paidAt>=s.openedAt).flatMap(o=>o.payments||[]).reduce((n,p)=>n+Number(p[field]||0),0)+(s.movements||[]).filter(m=>m.currency===currency).reduce((n,m)=>n+(m.type==='in'?1:-1)*Number(m.amount),0))*100);
 check(Number.isFinite(balance)&&balance>=amount,'Efectivo insuficiente');
 s.movements=[...(s.movements||[]),{id,date:at,type:'out',currency,amount:amount/100,reason,by:actor.id}];
}
export function guardarRemuneracion(state,employeeId,config,actor){
 authorize(actor);const next=structuredClone(state),ix=next.employees.findIndex(e=>e.id===employeeId);check(ix>=0,'Empleado inexistente');
 const e=configurarRemuneracion(next.employees[ix],config.mode==='salary'&&config.currency==='VES'?{...config,salaryCents:redondearCentimosBs(config.salaryCents)}:config,actor);
 if(config.mode==='salary')e.originalSalaryCents=config.salaryCents;
 next.employees[ix]={...e,salaryBs:e.payMode==='salary'&&e.payCurrency==='VES'?e.salaryCents/100:0};return next;
}
export function guardarAdelanto(state,input,actor){
 authorize(actor);const next=structuredClone(state);next.employeeAdvances??=[];
 check(input.id&&!next.employeeAdvances.some(a=>a.id===input.id),'Adelanto duplicado');
 check(input.reason?.trim().length>=3,'Indica el motivo del adelanto');
 const emp=next.employees.find(e=>e.id===input.employeeId&&e.active)||deliveryPayrollPeople(next).find(e=>e.id===input.employeeId);check(emp&&(!emp.payMode||emp.payMode!=='delivery'||deliveryPayrollPeople(next).some(d=>d.id===emp.id&&!d.unlinked)),'Empleado o repartidor no vinculado');
 const record={...registrarAdelanto({...input,amount:redondearCentimosBs(input.amount),branchId:emp.branchId},emp,actor),originalAmountCents:input.amount,roundingAdjustmentCents:redondearCentimosBs(input.amount)-input.amount,branchId:input.branchId??null,cashBranchId:input.cashBranchId??(input.method==='Efectivo Bs'?input.branchId:null)};
 check(record.currency==='VES','La nómina semanal y sus adelantos se registran en Bs');
 cashOut(next,record.cashBranchId,record.amount,record.method,actor,record.id,record.at,'Adelanto '+record.employeeId);
 next.employeeAdvances.push(record);return next;
}
export function vistaNominaSemanal(state,employeeId,{absentDays=0,advanceCents=0,paymentDate=fechaCaracas()}={}){
 const emp=state.employees.find(e=>e.id===employeeId&&e.active);check(emp,'Empleado inexistente');
 check(emp.payMode==='salary','Configura el salario semanal del empleado');
 const purchases=(state.employeePurchases||[]).filter(p=>p.employeeId===employeeId&&p.status==='pending');
 const rate=tasaOperativaBs(state.settings.bsPerUsd);
 if(purchases.length)check(Number.isFinite(rate)&&rate>0&&state.settings.bcvRateMeta?.moneda==='EUR'&&state.settings.bcvRateMeta?.consultadoEn,'Tasa euro BCV no verificada');
 const consumption=Math.round(purchases.reduce((n,p)=>n+Number(p.totalUsd||0)*rate,0)*100);
 const advances=(state.employeeAdvances||[]).filter(a=>a.employeeId===employeeId&&a.currency==='VES'&&a.balance>0);
 const pending=advances.reduce((n,a)=>n+a.balance,0);check(Number.isSafeInteger(advanceCents)&&advanceCents>=0&&advanceCents<=pending,'Adelanto a descontar inválido');
 if(emp.payCurrency==='USD')check(rate>0&&state.settings.bcvRateMeta?.moneda==='EUR'&&!!state.settings.bcvRateMeta?.consultadoEn&&fechaCaracas(state.settings.bcvRateMeta.consultadoEn)===paymentDate,'Actualiza la tasa euro BCV del día de pago');
 const salaryInBs=emp.payCurrency==='USD'?redondearCentimosBs(Number(emp.salaryCents)*rate):emp.salaryCents;
 const calc=calcularNominaEmpleado({...emp,payCurrency:'VES',salaryCents:salaryInBs},{consumos:consumption,adelantos:advanceCents,diasFaltados:absentDays});const neto=redondearCentimosBs(calc.neto);
 return {...calc,baseSalaryCents:emp.salaryCents,baseSalaryCurrency:emp.payCurrency||'VES',originalNeto:calc.neto,neto,roundingAdjustment:neto-calc.neto,pendingAdvances:pending,purchaseIds:purchases.map(p=>p.id),rate:rate||null};
}
export function liquidarNominaSemanal(state,input,actor){
 authorize(actor);const next=structuredClone(state),emp=next.employees.find(e=>e.id===input.employeeId);
 check(/^\d{4}-S(?:0[1-9]|[1-4][0-9]|5[0-3])$/.test(input.period),'Usa el periodo AAAA-S01 a AAAA-S53');
 check(input.id&&!next.payroll.some(p=>p.id===input.id||(p.employeeId===input.employeeId&&p.period===input.period)),'Nómina ya liquidada');
 if(input.absentDays)check(input.reason?.trim().length>=3,'Indica el motivo de las faltas');
 check(['Efectivo Bs','Pago móvil','Transferencia','Punto de venta'].includes(input.method),'Selecciona un método en Bs');
 const calc=vistaNominaSemanal(next,input.employeeId,input);
 check(input.expectedNet===calc.neto,'Cambió el neto; revisa antes de pagar');
 const cashBranch=input.cashBranchId??emp.branchId;
 cashOut(next,cashBranch,calc.neto,input.method,actor,input.id,input.at,'Nómina '+input.period);
 let remaining=calc.adelantos;const advanceIds=[];
 for(const a of (next.employeeAdvances||[]).filter(a=>a.employeeId===emp.id&&a.currency==='VES'&&a.balance>0).sort((a,b)=>String(a.at).localeCompare(String(b.at)))){
  const amount=Math.min(remaining,a.balance);if(amount){a.balance-=amount;remaining-=amount;advanceIds.push({id:a.id,amount});}
 }
 for(const p of next.employeePurchases||[])if(calc.purchaseIds.includes(p.id))p.status='deducted';
 next.payroll.unshift({id:input.id,employeeId:emp.id,branchId:input.method==='Efectivo Bs'?cashBranch:null,cashBranchId:input.method==='Efectivo Bs'?cashBranch:null,period:input.period,at:input.at,by:actor.id,baseSalaryCents:calc.baseSalaryCents,baseSalaryCurrency:calc.baseSalaryCurrency,salaryBs:calc.salario/100,netBs:calc.neto/100,originalNetBs:calc.originalNeto/100,roundingAdjustmentBs:calc.roundingAdjustment/100,deductionBs:calc.descuento/100,absenceDeductionBs:calc.ausencia/100,consumptionDeductionBs:calc.consumos/100,advanceDeductionBs:calc.adelantos/100,absentDays:calc.diasFaltados,scheduledDays:calc.diasProgramados,absenceReason:input.reason||'',purchaseIds:calc.purchaseIds,advanceIds,rate:calc.rate,method:input.method});return next;
}
