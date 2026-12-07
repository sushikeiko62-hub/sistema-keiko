import {useState} from 'react';
import {useApp,uid,moneyBs,money} from '../store';
import {Heading} from '../componentes/Comunes';
import {permisoUsuario} from '../permisos';
import NominaSemanal from '../componentes/NominaSemanal';
export default function Personal(){
 const {db,update,user,cloudConfigured,operate}=useApp();
 const [name,setName]=useState(''),[salary,setSalary]=useState(''),[msg,setMsg]=useState('');
 const branch=db.settings.activeBranchId||'central';
 const pending=emp=>(db.employeePurchases||[]).filter(p=>p.status==='pending'&&p.employeeId===emp.id);
 return <><Heading title="Personal, asistencia y nómina" subtitle="Revisa salario, consumos, faltas y total neto antes de liquidar."/>
 <section className="panel narrow"><h2>Registrar empleado</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label><label>Salario semanal (Bs)<input type="number" min="0" value={salary} onChange={e=>setSalary(e.target.value)}/></label>
 <button className="btn primary" disabled={!name.trim()||Number(salary)<=0} onClick={async ()=>{try{if(cloudConfigured){await operate('employee_register',{name:name.trim(),salaryBs:Number(salary),branchId:branch});}else{await update(s=>{s.employees.push({id:uid(),name:name.trim(),salaryBs:Number(salary),active:true,branchId:branch});return s;});}setName('');setSalary('');setMsg('Empleado registrado.');}catch(e){setMsg(e.message);}}}>Registrar</button></section>
 <section className="panel"><h2>Empleados y registros</h2>
 {db.employees.filter(e=>e.active&&e.branchId===branch).map(e=><div className="employee-row" key={e.id}><div><strong>{e.name}</strong><small>Salario {moneyBs(Number(e.salaryBs))} · Consumos pendientes: {money(pending(e).reduce((n,p)=>n+p.totalUsd,0))}</small></div><div className="row">
 <button className="btn muted" onClick={async ()=>{try{if(cloudConfigured){await operate('attendance_mark',{employeeId:e.id,branchId:branch});}else{await update(s=>{s.attendance.unshift({id:uid(),employeeId:e.id,at:new Date().toISOString(),type:'entrada',branchId:branch});return s;});}setMsg('Asistencia registrada.');}catch(err){setMsg(err.message);}}}>Marcar asistencia</button>
</div></div>)}</section>
 {(permisoUsuario(user,'nomina')||permisoUsuario(user,'vales'))&&<NominaSemanal/>}
 {msg&&<div className="feedback">{msg}</div>}
 <section className="panel"><h2>Historial de nómina</h2>{db.payroll.filter(x=>(x.branchId||'central')===branch).map(x=><div className="list-line" key={x.id}><span>{db.employees.find(e=>e.id===x.employeeId)?.name} · {x.period||''} · {new Date(x.at).toLocaleString('es-VE')}</span><strong>{moneyBs(x.netBs)} netos · Descuento {moneyBs(x.deductionBs)}{x.absentDays!=null&&' · Faltas: '+x.absentDays+' ('+moneyBs(x.absenceDeductionBs||0)+')'}</strong></div>)}</section></>;
}
