import {useState} from 'react';
import {useApp,uid,moneyBs,money} from '../store';
import {Heading} from '../componentes/Comunes';
import {hayTasaVerificada} from '../servicios/tasaBCV';
export default function Personal(){
 const {db,update,user,cloudConfigured,operate}=useApp();const [period,setPeriod]=useState('');const [name,setName]=useState('');const [salary,setSalary]=useState('');const [msg,setMsg]=useState('');
 const rate=db.settings.bsPerUsd;
 const open=db.employeePurchases.filter(p=>p.status==='pending');
 const paidIds=new Set(db.payroll.flatMap(p=>p.purchaseIds||[]));
 const pay=async emp=>{
  if(!hayTasaVerificada(db.settings)){setMsg('No hay tasa BCV verificada para calcular los descuentos en bolívares.');return;}
  const purchases=open.filter(p=>p.employeeId===emp.id&&!paidIds.has(p.id));
  const deductionBs=purchases.reduce((n,p)=>n+p.totalUsd*rate,0);
  const salaryBs=Number(emp.salaryBs||0);
  if(deductionBs>salaryBs+0.01){setMsg('Los descuentos superan el salario. Revisa las deducciones autorizadas antes de procesar.');return;}
  if(!window.confirm('Confirmar nómina de '+emp.name+' por Bs '+(salaryBs-deductionBs).toFixed(2)+'?'))return;
  if(cloudConfigured){try{if(!period.trim())throw Error('Indica el periodo que vas a pagar');await operate('payroll_run',{employeeId:emp.id,period:period.trim(),branchId:db.settings.activeBranchId});setMsg('Nómina pagada y registrada en la nube.');}catch(e){setMsg(e.message);}return;}
  update(s=>{const ids=purchases.map(p=>p.id);s.payroll.unshift({id:uid(),employeeId:emp.id,at:new Date().toISOString(),salaryBs,deductionBs,netBs:salaryBs-deductionBs,purchaseIds:ids,rate,by:user.id});for(const item of s.employeePurchases){if(ids.includes(item.id))item.status='deducted';}return s;});
  setMsg('Nómina registrada; los consumos de este pago no podrán descontarse nuevamente.');
 };
 return <><Heading title="Personal, asistencia y nómina" subtitle="Control de empleados y descuentos por consumos aprobados."/>
 <section className="panel narrow"><h2>Registrar empleado</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label><label>Salario del periodo (Bs)<input type="number" min="0" value={salary} onChange={e=>setSalary(e.target.value)}/></label>
 <button className="btn primary" disabled={!name.trim()||Number(salary)<=0} onClick={async ()=>{if(cloudConfigured){try{await operate('employee_register',{name:name.trim(),salaryBs:Number(salary),branchId:db.settings.activeBranchId});setName('');setSalary('');setMsg('Empleado registrado.');}catch(e){setMsg(e.message);}return;}update(s=>{s.employees.push({id:uid(),name:name.trim(),salaryBs:Number(salary),active:true,branchId:s.settings.activeBranchId||'central'});return s;});setName('');setSalary('');}}>Registrar</button></section>
 <section className="panel"><h2>Empleados y registros</h2><label>Periodo de nómina a liquidar (obligatorio)<input value={period} onChange={e=>setPeriod(e.target.value)} placeholder="Ej. 2026-12-primera-quincena" /></label>{db.employees.filter(e=>e.branchId===(db.settings.activeBranchId||'central')).map(e=><div className="employee-row" key={e.id}><div><strong>{e.name}</strong><small>Salario Bs {Number(e.salaryBs).toFixed(2)} · Consumos pendientes: {money(open.filter(p=>p.employeeId===e.id).reduce((n,p)=>n+p.totalUsd,0))}</small></div><div className="row">
 <button className="btn muted" onClick={async ()=>{if(cloudConfigured){try{await operate('attendance_mark',{employeeId:e.id,branchId:db.settings.activeBranchId});setMsg('Asistencia registrada.')}catch(err){setMsg(err.message)}return;}update(s=>{s.attendance.unshift({id:uid(),employeeId:e.id,at:new Date().toISOString(),type:'entrada'});return s;});}}>Marcar asistencia</button>
 <button className="btn primary" onClick={()=>pay(e)}>Procesar nómina</button></div></div>)}</section>
 {msg&&<div className="feedback">{msg}</div>}
 <section className="panel"><h2>Historial de nómina</h2>{db.payroll.map(x=><div className="list-line" key={x.id}><span>{db.employees.find(e=>e.id===x.employeeId)?.name} · {new Date(x.at).toLocaleString('es-VE')}</span><strong>{moneyBs(x.netBs)} netos · Descuento {moneyBs(x.deductionBs)}</strong></div>)}
 <p className="help">Prototipo de cálculo: requiere validación de periodicidad, límites legales, autorización de descuentos y adelantos antes de usar nóminas reales.</p></section></>;
}
