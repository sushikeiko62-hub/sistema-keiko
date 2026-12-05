import {useState} from 'react';
import {Building2} from 'lucide-react';
import {useApp,uid} from '../store';
import {Heading,Stat} from '../componentes/Comunes';
export default function Sucursales(){
 const {db,update,user,jornada,seleccionarJornada}=useApp();const [name,setName]=useState('');
 const active=jornada?.branchId;
 return <><Heading title="Sucursales" subtitle="Administración de sedes y selección de sede para esta sesión."/>
 <div className="stats-grid"><Stat label="Sucursales activas" value={String(db.branches.filter(b=>b.active).length)} icon={Building2}/></div>
 <section className="panel"><h2>Sucursales registradas</h2>
 {db.branches.map(b=><div className="list-line" key={b.id}><div><strong>{b.name}</strong><small>{b.id===active?'Sucursal seleccionada':'Sede disponible'}</small></div><button className="btn muted" disabled={b.id===active||!b.active||jornada?.mode!=='admin'} onClick={()=>seleccionarJornada('admin',b.id)}>Seleccionar</button></div>)}
 </section><section className="panel narrow"><h2>Crear sucursal</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)} placeholder="Ej. Sucursal norte"/></label>
 <button className="btn primary" disabled={!name.trim()||user.role!=='owner'} onClick={()=>{update(s=>{s.branches.push({id:uid(),name:name.trim(),active:true});return s;});setName('');}}>Agregar sucursal</button>
 <p className="help">En producción cada sucursal tendrá inventario, caja, pedidos y permisos separados mediante políticas de base de datos.</p></section></>;
}
