import {useMemo,useState} from 'react';
import {PANTALLAS} from '../permisos';
import {uid,useApp} from '../store';
import {Heading} from '../componentes/Comunes';
export default function Usuarios(){
 const {db,update,user}=useApp();
 const [name,setName]=useState(''),[username,setUsername]=useState(''),[password,setPassword]=useState('');
 const [permissions,setPermissions]=useState([]),[special,setSpecial]=useState(false),[selected,setSelected]=useState('');
 const [message,setMessage]=useState('');
 const owner=user?.role==='owner';
 const duplicate=useMemo(()=>db.users.some(u=>u.username.toLowerCase()===username.trim().toLowerCase()),[db.users,username]);
 if(!owner)return <p>No tienes permiso para administrar cuentas.</p>;
 return <><Heading title="Usuarios y permisos" subtitle="Gestión de cuentas con Supabase Auth"/><section className="panel"><h2>Creación de empleados temporalmente bloqueada</h2><p>Las cuentas nuevas deben crearse desde una función segura del servidor, nunca guardando contraseñas en el navegador ni en el estado compartido. Se está preparando el alta mediante Supabase Auth.</p></section></>;
 const add=()=>{
  if(!name.trim()||!username.trim()||password.length<10||duplicate)return;
  update(s=>{s.users.push({id:uid(),name:name.trim(),username:username.trim(),password,role:'employee',active:true,permissions:[...permissions],specialAuthorization:special});return s;});
  setName('');setUsername('');setPassword('');setPermissions([]);setSpecial(false);
  setMessage('Usuario agregado al almacenamiento local. No usar credenciales reales hasta activar Supabase Auth.');
 };
 const selectedUser=db.users.find(u=>u.id===selected);
 return <><Heading title="Usuarios y permisos" subtitle="Cada empleado tiene permisos individuales, sin selector de roles."/>
 <div className="two-cols"><section className="panel"><h2>Usuarios registrados</h2>
 {db.users.map(u=><div className="list-line" key={u.id}><div><strong>{u.name}</strong><small>@{u.username}{u.id==='u-owner'?' · Cuenta principal':''}</small></div>
 {u.id!=='u-owner'&&<label className="toggle"><input type="checkbox" checked={!!u.active} onChange={e=>update(s=>{s.users.find(x=>x.id===u.id).active=e.target.checked;return s;})}/>{u.active?'Activo':'Inactivo'}</label>}</div>)}</section>
 <section className="panel"><h2>Crear empleado</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)}/></label>
 <label>Usuario<input value={username} onChange={e=>setUsername(e.target.value)}/></label>
 <label>Contraseña (mínimo 10 caracteres)<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
 <h3>Permisos individuales</h3><div className="permission-grid">{PANTALLAS.map(([id,label])=><label className="permission-check" key={id}><input type="checkbox" checked={permissions.includes(id)} onChange={e=>setPermissions(v=>e.target.checked?[...v,id]:v.filter(x=>x!==id))}/>{label}</label>)}</div>
 <label className="permission-check"><input type="checkbox" checked={special} onChange={e=>setSpecial(e.target.checked)}/>Puede autorizar operaciones especiales</label>
 <button className="btn primary full" disabled={!name.trim()||!username.trim()||password.length<10||duplicate} onClick={add}>Guardar empleado</button>
 <p className="help">Pendiente: Supabase Auth y validación de permisos en servidor. No introducir contraseñas reales todavía.</p></section></div>
 <section className="panel"><h2>Editar permisos individuales</h2><label>Empleado<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Seleccionar</option>{db.users.filter(u=>u.id!=='u-owner').map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
 {selectedUser&&<><div className="permission-grid">{PANTALLAS.map(([id,label])=><label className="permission-check" key={id}><input type="checkbox" checked={(selectedUser.permissions||[]).includes(id)} onChange={e=>update(s=>{const u=s.users.find(x=>x.id===selected);u.permissions=e.target.checked?[...new Set([...(u.permissions||[]),id])]:(u.permissions||[]).filter(x=>x!==id);return s;})}/>{label}</label>)}</div>
 <label className="permission-check"><input type="checkbox" checked={!!selectedUser.specialAuthorization} onChange={e=>update(s=>{s.users.find(x=>x.id===selected).specialAuthorization=e.target.checked;return s;})}/>Autorizar operaciones especiales</label></>}</section>
 {message&&<p className="feedback">{message}</p>}</>;
}
