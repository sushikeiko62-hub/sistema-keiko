import {useState} from 'react';
import {Building2} from 'lucide-react';
import {useApp,uid} from '../store';
import {Heading,Stat} from '../componentes/Comunes';
export default function Sucursales(){
 const {db,update}=useApp();const [name,setName]=useState('');
 const active=db.settings.activeBranchId||'central';
 const [editing,setEditing]=useState(null);
 const [editedName,setEditedName]=useState('');
 return <><Heading title="Sucursales" subtitle="Administración de las sucursales del negocio."/>
 <div className="stats-grid"><Stat label="Sucursales activas" value={String(db.branches.filter(b=>b.active).length)} icon={Building2}/></div>
 <section className="panel"><h2>Sucursales registradas</h2>
 {db.branches.map(b=><div className="list-line" key={b.id}><div><strong>{b.id==='central'?'Sucursal Principal':b.name}</strong><small>{b.id===active?'Sucursal seleccionada':'Sede disponible'}</small>{editing===b.id && b.id!=='central' && <label>Nuevo nombre<input value={editedName} onChange={e=>setEditedName(e.target.value)}/></label>}</div><div><button className="btn muted" disabled={b.id===active||!b.active} onClick={()=>update(s=>{s.settings.activeBranchId=b.id;return s;})}>Seleccionar</button>{b.id!=='central' && (editing===b.id?<button className="btn primary" disabled={!editedName.trim()} onClick={()=>{update(s=>{const branch=s.branches.find(x=>x.id===b.id);if(branch)branch.name=editedName.trim();return s;});setEditing(null);}}>Guardar nombre</button>:<button className="btn muted" onClick={()=>{setEditing(b.id);setEditedName(b.name);}}>Cambiar nombre</button>)}</div></div>)}
 </section><section className="panel narrow"><h2>Crear sucursal</h2><label>Nombre<input value={name} onChange={e=>setName(e.target.value)} placeholder="Ej. Sucursal norte"/></label>
 <button className="btn primary" disabled={!name.trim()} onClick={()=>{update(s=>{s.branches.push({id:uid(),name:name.trim(),active:true});return s;});setName('');}}>Agregar sucursal</button>
 <p className="help">Las ventas, los pedidos y las cajas se identifican por sucursal. La seguridad de los permisos requiere validación en el servidor.</p></section></>;
}
