import {useCallback,useEffect,useState} from 'react';
import {PANTALLAS} from '../permisos';
import {useApp} from '../store';
import {Heading} from '../componentes/Comunes';
import {supabase} from '../servicios/supabase';

export default function Usuarios(){
 const {user}=useApp();
 const [employees,setEmployees]=useState([]);
 const [name,setName]=useState(''),[username,setUsername]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState('');
 const [permissions,setPermissions]=useState([]),[special,setSpecial]=useState(false);
 const [selected,setSelected]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const owner=user?.role==='owner';
 const refresh=useCallback(async()=>{
  if(!supabase||!owner)return;
  const {data,error}=await supabase.from('profiles').select('id,full_name,username,role,active,permissions,special_authorization').order('created_at',{ascending:false});
  if(error)throw error;
  setEmployees(data||[]);
 },[owner]);
 useEffect(()=>{refresh().catch(e=>setMessage('No se pudieron cargar empleados: '+e.message))},[refresh]);
 if(!owner)return <p>No tienes permiso para administrar cuentas.</p>;
 const add=async()=>{
  setBusy(true);setMessage('');
  try{
   const {data,error}=await supabase.functions.invoke('keiko-create-employee',{body:{name,username,email,password,permissions,specialAuthorization:special}});
   if(error||data?.error)throw Error(data?.error||error?.message||'No se pudo crear');
   setName('');setUsername('');setEmail('');setPassword('');setPermissions([]);setSpecial(false);
   await refresh();setMessage('Empleado registrado en Supabase Auth.');
  }catch(e){setMessage('Error: '+e.message)}finally{setBusy(false)}
 };
 const patch=async(id,changes)=>{
  setBusy(true);setMessage('');
  try{
   const {error}=await supabase.from('profiles').update(changes).eq('id',id).neq('role','owner');
   if(error)throw error;
   await refresh();setMessage('Permisos actualizados en Supabase.');
  }catch(e){setMessage('Error: '+e.message)}finally{setBusy(false)}
 };
 const current=employees.find(x=>x.id===selected&&x.role!=='owner');
 return <><Heading title="Usuarios y permisos" subtitle="Cuentas reales de Supabase Auth; permisos guardados en la nube."/>
 <div className="two-cols"><section className="panel"><h2>Empleados registrados</h2>
 {employees.map(e=><div className="list-line" key={e.id}><div><strong>{e.full_name}</strong><small>@{e.username||'sin usuario'} {e.role==='owner'?' · Dueño':''}</small></div>
 {e.role!=='owner'&&<label className="toggle"><input disabled={busy} type="checkbox" checked={e.active} onChange={x=>patch(e.id,{active:x.target.checked})}/>{e.active?'Activo':'Inactivo'}</label>}</div>)}</section>
 <section className="panel"><h2>Crear empleado</h2>
 <label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label>
 <label>Correo electrónico<input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
 <label>Usuario<input value={username} onChange={e=>setUsername(e.target.value)}/></label>
 <label>Contraseña (mínimo 12 caracteres)<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
 <h3>Permisos individuales</h3><div className="permission-grid">{PANTALLAS.map(([id,label])=><label className="permission-check" key={id}><input type="checkbox" checked={permissions.includes(id)} onChange={e=>setPermissions(v=>e.target.checked?[...v,id]:v.filter(x=>x!==id))}/>{label}</label>)}</div>
 <label className="permission-check"><input type="checkbox" checked={special} onChange={e=>setSpecial(e.target.checked)}/>Puede autorizar operaciones especiales</label>
 <button className="btn primary full" disabled={busy||!name.trim()||!username.trim()||!email.includes('@')||password.length<12} onClick={add}>Guardar empleado</button>
 </section></div>
 <section className="panel"><h2>Editar permisos individuales</h2><label>Empleado<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Seleccionar</option>{employees.filter(e=>e.role!=='owner').map(e=><option key={e.id} value={e.id}>{e.full_name}</option>)}</select></label>
 {current&&<><div className="permission-grid">{PANTALLAS.map(([id,label])=><label className="permission-check" key={id}><input disabled={busy} type="checkbox" checked={(current.permissions||[]).includes(id)} onChange={e=>patch(current.id,{permissions:e.target.checked?[...new Set([...(current.permissions||[]),id])]:(current.permissions||[]).filter(x=>x!==id)})}/>{label}</label>)}</div>
 <label className="permission-check"><input disabled={busy} type="checkbox" checked={current.special_authorization} onChange={e=>patch(current.id,{special_authorization:e.target.checked})}/>Autorizar operaciones especiales</label></>}</section>
 {message&&<p className="feedback" role="status">{message}</p>}</>;
}
