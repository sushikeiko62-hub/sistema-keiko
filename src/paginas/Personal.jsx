import {useEffect,useState} from 'react';
import {useApp,uid,moneyBs} from '../store';
import {Heading} from '../componentes/Comunes';
import {permisoUsuario} from '../permisos';
import NominaSemanal from '../componentes/NominaSemanal';
import {fechaCaracas,semanaDe,sumarDias,diasMes,resumenAsistencia} from '../lib/asistenciaSemanal';
const labels=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
const statusText={present:'Presente',absent:'Inasistencia',unmarked:'Sin registro',today:'Por marcar',future:'Próximo'};
export default function Personal(){
 const {db,update,user,jornada,cloudConfigured,operate}=useApp();
 const [name,setName]=useState(''),[salary,setSalary]=useState(''),[msg,setMsg]=useState('');
 const [today,setToday]=useState(fechaCaracas),[weekOffset,setWeekOffset]=useState(0),[month,setMonth]=useState(''),[busy,setBusy]=useState(false),[detail,setDetail]=useState(''),[selectedDay,setSelectedDay]=useState('');
 useEffect(()=>{const t=setInterval(()=>setToday(fechaCaracas()),30000);return()=>clearInterval(t);},[]);
 const branch=jornada?.mode==='admin'?null:db.settings.activeBranchId;
 const week=semanaDe(sumarDias(today,weekOffset*7)),monthKey=month||today.slice(0,7);
 const monthDays=diasMes(monthKey);
 const employees=db.employees.filter(e=>e.active),historical=db.employees;
 const run=async(fn,ok)=>{if(busy)return;setBusy(true);setMsg('');try{await fn();setMsg(ok);}catch(e){setMsg(e.message);}finally{setBusy(false);}};
 const day=week.days.includes(selectedDay)&&selectedDay<=today?selectedDay:week.days.includes(today)?today:week.end;
 const mark=(emp,type)=>run(async()=>{
  const status=resumenAsistencia(db.attendance,emp.id,[day],today).statuses[0].status;
  if(['present','absent','future'].includes(status))throw Error('Este día ya tiene registro o es futuro.');
  if(cloudConfigured){await operate('attendance_mark',{employeeId:emp.id,branchId:branch,day,type});}
  else{await update(s=>{s.attendance??=[];if(['present','absent'].includes(resumenAsistencia(s.attendance,emp.id,[day],today).statuses[0].status))throw Error('Ya existe un registro para ese día');s.attendance.unshift({id:uid(),employeeId:emp.id,day,at:new Date().toISOString(),type,branchId:branch,by:user.id});return s;});}
 },type==='entrada'?'Asistencia registrada.':'Inasistencia registrada.');
 const toggle=emp=>{const active=!emp.active;if(!window.confirm(active?'¿Reactivar a '+emp.name+'?':'¿Retirar a '+emp.name+' de la lista activa? Liquida primero su salario final. Se conserva el historial.'))return;
 run(async()=>{if(cloudConfigured){await operate('employee_set_active',{employeeId:emp.id,active,branchId:branch});}else{await update(s=>{if(!active&&((s.employeeAdvances||[]).some(a=>a.employeeId===emp.id&&Number(a.balance)>0)||(s.employeePurchases||[]).some(a=>a.employeeId===emp.id&&a.status==='pending')))throw Error('Liquida los vales y consumos pendientes antes de retirar al empleado');const e=s.employees.find(x=>x.id===emp.id);if(!e)throw Error('Empleado inexistente');e.active=active;e.activeChangedAt=new Date().toISOString();e.activeChangedBy=user.id;return s;});}},active?'Empleado reactivado.':'Empleado retirado.');};
 return <><Heading title="Personal, asistencia y nómina" subtitle="Control centralizado de ambas sedes. Una asistencia por persona y día."/>
 <section className="panel"><h2>Asistencia semanal</h2><div className="row"><button className="btn muted" onClick={()=>setWeekOffset(x=>x-1)}>Anterior</button><strong>{week.start} — {week.end}</strong><button className="btn muted" disabled={weekOffset>=0} onClick={()=>setWeekOffset(x=>x+1)}>Siguiente</button><button className="btn muted" onClick={()=>setWeekOffset(0)}>Semana actual</button></div>
 <label>Día a registrar<select value={day} onChange={e=>setSelectedDay(e.target.value)}>{week.days.filter(d=>d<=today).map(d=><option key={d} value={d}>{d}</option>)}</select></label><p className="help">La semana cambia automáticamente cada lunes (Caracas). Los días sin registro no son faltas confirmadas; revisa descansos y permisos antes de descontar.</p>
 <div style={{overflowX:'auto'}}><table style={{width:'100%',minWidth:660,textAlign:'center'}}><thead><tr><th scope="col">Empleado</th>{week.days.map((day,i)=><th scope="col" key={day}>{labels[i]} {day.slice(-2)}</th>)}<th scope="col">Asistencias</th><th scope="col">Inasistencias</th><th scope="col">Sin registro</th><th scope="col">Registrar</th></tr></thead><tbody>{employees.map(e=>{const summary=resumenAsistencia(db.attendance,e.id,week.days,today),marked=['present','absent'].includes(resumenAsistencia(db.attendance,e.id,[day],today).statuses[0].status);return <tr key={e.id}><th scope="row">{e.name}</th>{summary.statuses.map(x=><td key={x.day} title={statusText[x.status]} aria-label={statusText[x.status]} style={{padding:8,color:x.status==='present'?'#15803d':x.status==='absent'?'#b91c1c':x.status==='unmarked'?'#b45309':'inherit'}}>{x.status==='present'?'✓':x.status==='absent'?'✕':x.status==='unmarked'?'—':x.status==='today'?'○':'·'}</td>)}<td>{summary.present}</td><td>{summary.absent}</td><td>{summary.unmarked}</td><td>{marked?<span>Registrado</span>:<div className="row"><button className="btn muted" disabled={busy} onClick={()=>mark(e,'entrada')}>Asistencia</button><button className="btn muted" disabled={busy} onClick={()=>mark(e,'inasistencia')}>Inasistencia</button></div>}</td></tr>})}</tbody></table></div>
 {!employees.length&&<p className="help">No hay empleados activos.</p>}
 </section>
 <section className="panel"><h2>Historial mensual de asistencia</h2><label>Mes<input type="month" value={monthKey} max={today.slice(0,7)} onChange={e=>setMonth(e.target.value)}/></label><p className="help">Consulta los registros anteriores sin borrarlos al iniciar otra semana.</p>
 {historical.map(e=>{const summary=resumenAsistencia(db.attendance,e.id,monthDays,today);return <div key={e.id}><div className="list-line"><span>{e.name}{!e.active?' (inactivo)':''}</span><strong>{summary.present} asistencias · {summary.absent} inasistencias · {summary.unmarked} días sin registro</strong><button className="btn muted" aria-expanded={detail===e.id} onClick={()=>setDetail(detail===e.id?'':e.id)}>Ver días</button></div>{detail===e.id&&<div style={{display:'flex',flexWrap:'wrap',gap:8,padding:8}}>{summary.statuses.map(x=><span key={x.day} title={statusText[x.status]}>{x.day.slice(-2)}: {statusText[x.status]}</span>)}</div>}</div>})}</section>
 {user?.role==='owner'&&<section className="panel"><h2>Administrar empleados</h2><p className="help">Retirar no borra nóminas, vales ni asistencias; liquida los pagos antes de retirar.</p>{db.employees.map(e=><div className="list-line" key={e.id}><span>{e.name} · {e.active?'Activo':'Retirado'}</span><button className="btn muted" disabled={busy} onClick={()=>toggle(e)}>{e.active?'Eliminar de activos':'Reactivar'}</button></div>)}</section>}
 <section className="panel narrow"><h2>Registrar empleado</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label><label>Salario semanal (Bs)<input type="number" min="0" value={salary} onChange={e=>setSalary(e.target.value)}/></label>
 <button className="btn primary" disabled={busy||!name.trim()||Number(salary)<=0} onClick={()=>run(async()=>{if(cloudConfigured){await operate('employee_register',{name:name.trim(),salaryBs:Number(salary),branchId:branch});}else{await update(s=>{s.employees.push({id:uid(),name:name.trim(),salaryBs:Number(salary),active:true,branchId:null});return s;});}setName('');setSalary('');},'Empleado registrado.')}>Registrar</button></section>
 {(permisoUsuario(user,'nomina')||permisoUsuario(user,'vales'))&&<NominaSemanal/>}
 {msg&&<div className="feedback" role="status">{msg}</div>}
 {permisoUsuario(user,'nomina')&&<section className="panel"><h2>Historial de nómina</h2>{db.payroll.map(x=><div className="list-line" key={x.id}><span>{db.employees.find(e=>e.id===x.employeeId)?.name} · {x.period||''} · {new Date(x.at).toLocaleString('es-VE')}</span><strong>{moneyBs(x.netBs)} netos · Descuento {moneyBs(x.deductionBs)}{x.absentDays!=null&&' · Faltas: '+x.absentDays+' ('+moneyBs(x.absenceDeductionBs||0)+')'}</strong></div>)}</section>}</>;
}
