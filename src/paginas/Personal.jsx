import {useState} from 'react';
import {useApp,uid,moneyBs,money} from '../store';
import {Heading} from '../componentes/Comunes';
import {hayTasaVerificada} from '../servicios/tasaBCV';
import {calcularNomina} from '../lib/reglasV5';
import NominaSemanal from '../componentes/NominaSemanal';
export default function Personal(){
 const {db,update,user,cloudConfigured,operate}=useApp();
 const [period,setPeriod]=useState(''),[name,setName]=useState(''),[salary,setSalary]=useState(''),[msg,setMsg]=useState('');
 const [selected,setSelected]=useState(null),[days,setDays]=useState(''),[absent,setAbsent]=useState('0'),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
 const branch=db.settings.activeBranchId||'central',rate=db.settings.bsPerUsd;
 const open=db.employeePurchases.filter(p=>p.status==='pending');
 const paidIds=new Set(db.payroll.flatMap(p=>p.purchaseIds||[]));
 const pending=emp=>open.filter(p=>p.employeeId===emp.id&&!paidIds.has(p.id));
 const preview=emp=>{if(!Number.isInteger(Number(days))||Number(days)<1||Number(days)>7)throw Error('Indica de 1 a 7 días programados de la semana.');return calcularNomina({salario:Math.round(Number(emp.salaryBs||0)*100),consumos:Math.round(pending(emp).reduce((n,p)=>n+p.totalUsd*rate,0)*100),diasProgramados:Number(days),diasFaltados:Number(absent)});};
 const chosen=db.employees.find(e=>e.id===selected&&e.active&&e.branchId===branch);
 let calculation=null,previewError='';
 if(chosen){try{if(!hayTasaVerificada(db.settings))throw Error('No hay tasa BCV verificada.');calculation=preview(chosen);}catch(e){previewError=e.message;}}
 const pay=async emp=>{
  if(busy)return;
  try{
   if(period.trim().length<4||period.trim().length>25)throw Error('Indica un periodo válido (4 a 25 caracteres).');
   if(db.payroll.some(p=>p.employeeId===emp.id&&p.period===period.trim()))throw Error('Nómina ya pagada para este periodo.');
   if(!hayTasaVerificada(db.settings))throw Error('No hay tasa BCV verificada.');
   const calc=preview(emp);
   if(calc.diasFaltados>0&&(user.role!=='owner'||reason.trim().length<3))throw Error('Confirma las faltas no remuneradas como dueño e indica el motivo.');
   if(!window.confirm('Confirmar nómina de '+emp.name+' por '+moneyBs(calc.neto/100)+'?'))return;
   setBusy(true);
   if(cloudConfigured){await operate('payroll_run_v5',{employeeId:emp.id,period:period.trim(),branchId:branch,scheduledDays:calc.diasProgramados,absentDays:calc.diasFaltados,absenceReason:reason.trim()});}
   else {
    const purchases=pending(emp);
    await update(s=>{const ids=purchases.map(p=>p.id);s.payroll.unshift({id:uid(),employeeId:emp.id,period:period.trim(),at:new Date().toISOString(),salaryBs:calc.salario/100,deductionBs:calc.descuento/100,netBs:calc.neto/100,consumptionDeductionBs:calc.consumos/100,absenceDeductionBs:calc.ausencia/100,scheduledDays:calc.diasProgramados,absentDays:calc.diasFaltados,absenceReason:reason.trim(),purchaseIds:ids,rate,by:user.id,branchId:branch});for(const item of s.employeePurchases){if(ids.includes(item.id))item.status='deducted';}return s;});
   }
   setSelected(null);setMsg('Nómina registrada correctamente.');
  }catch(e){setMsg(e.message);}finally{setBusy(false);}
 };
 return <><Heading title="Personal, asistencia y nómina" subtitle="Revisa salario, consumos, faltas y total neto antes de liquidar."/>
 <section className="panel narrow"><h2>Registrar empleado</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label><label>Salario semanal (Bs)<input type="number" min="0" value={salary} onChange={e=>setSalary(e.target.value)}/></label>
 <button className="btn primary" disabled={!name.trim()||Number(salary)<=0} onClick={async ()=>{try{if(cloudConfigured){await operate('employee_register',{name:name.trim(),salaryBs:Number(salary),branchId:branch});}else{await update(s=>{s.employees.push({id:uid(),name:name.trim(),salaryBs:Number(salary),active:true,branchId:branch});return s;});}setName('');setSalary('');setMsg('Empleado registrado.');}catch(e){setMsg(e.message);}}}>Registrar</button></section>
 <section className="panel"><h2>Empleados y registros</h2><label>Semana de nómina a liquidar<input value={period} onChange={e=>setPeriod(e.target.value)} placeholder="Ej. 2026-S49" maxLength="25"/></label>
 {db.employees.filter(e=>e.active&&e.branchId===branch).map(e=><div className="employee-row" key={e.id}><div><strong>{e.name}</strong><small>Salario {moneyBs(Number(e.salaryBs))} · Consumos pendientes: {money(pending(e).reduce((n,p)=>n+p.totalUsd,0))}</small></div><div className="row">
 <button className="btn muted" onClick={async ()=>{try{if(cloudConfigured){await operate('attendance_mark',{employeeId:e.id,branchId:branch});}else{await update(s=>{s.attendance.unshift({id:uid(),employeeId:e.id,at:new Date().toISOString(),type:'entrada',branchId:branch});return s;});}setMsg('Asistencia registrada.');}catch(err){setMsg(err.message);}}}>Marcar asistencia</button>
 {user.role!=='owner'&&<button className="btn primary" onClick={()=>{setSelected(e.id);setDays('');setAbsent('0');setReason('');}}>Revisar nómina</button>}</div></div>)}</section>
 {user.role==='owner'&&<NominaSemanal/>}
 {user.role!=='owner'&&chosen&&<section className="panel narrow"><h2>Liquidar nómina · {chosen.name}</h2><p className="help">Confirma los días de la semana y solo las faltas no remuneradas. No se descuentan automáticamente permisos justificados.</p>
 <label>Días programados de la semana<input type="number" min="1" max="7" step="1" value={days} onChange={e=>setDays(e.target.value)}/></label>
 <label>Días faltados no remunerados<input type="number" min="0" max={Number(days)||0} step="1" value={absent} onChange={e=>setAbsent(e.target.value)} disabled={user.role!=='owner'}/></label>
 {Number(absent)>0&&<label>Motivo de las faltas<input maxLength="500" value={reason} onChange={e=>setReason(e.target.value)}/></label>}
 {calculation?<><div className="list-line"><span>Salario semanal</span><strong>{moneyBs(calculation.salario/100)}</strong></div><div className="list-line"><span>Consumos aprobados</span><strong>− {moneyBs(calculation.consumos/100)}</strong></div><div className="list-line"><span>Descuento por {calculation.diasFaltados} faltas</span><strong>− {moneyBs(calculation.ausencia/100)}</strong></div><div className="list-line"><strong>Total neto a pagar</strong><strong>{moneyBs(calculation.neto/100)}</strong></div></>:<p className="help">{previewError}</p>}
 <div className="row"><button className="btn muted" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button><button className="btn primary" disabled={busy||!calculation||!period.trim()||(Number(absent)>0&&reason.trim().length<3)} onClick={()=>pay(chosen)}>{busy?'Registrando…':'Confirmar pago'}</button></div></section>}
 {msg&&<div className="feedback">{msg}</div>}
 <section className="panel"><h2>Historial de nómina</h2>{db.payroll.filter(x=>(x.branchId||'central')===branch).map(x=><div className="list-line" key={x.id}><span>{db.employees.find(e=>e.id===x.employeeId)?.name} · {x.period||''} · {new Date(x.at).toLocaleString('es-VE')}</span><strong>{moneyBs(x.netBs)} netos · Descuento {moneyBs(x.deductionBs)}{x.absentDays!=null&&' · Faltas: '+x.absentDays+' ('+moneyBs(x.absenceDeductionBs||0)+')'}</strong></div>)}</section></>;
}
