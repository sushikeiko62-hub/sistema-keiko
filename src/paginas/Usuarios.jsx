/**
 * Alta de personal y configuración del negocio.
 * Aquí el dueño controla usuarios, permisos básicos y ajustes generales.
 */
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Settings } from 'lucide-react';
import { roles } from '../roles';
import { PERMISOS_CONFIGURABLES, PERMISOS_ROL } from '../permisos';
import { moneyBs, uid, useApp } from '../store';
import { hayTasaVerificada, tasaPuedeEstarDesactualizada } from '../servicios/tasaBCV';
import { Heading } from '../componentes/Comunes';
import { supabase } from '../lib/supabase';
import CampoClave from '../componentes/CampoClave';

export default function UsersPage() {
  const { db, update, cloudConfigured, user, refreshCloud } = useApp();
  const [cloudEditing,setCloudEditing]=useState(null);
  const [cloudNotice,setCloudNotice]=useState('');
  const [workRegister,setWorkRegister]=useState([]),[workError,setWorkError]=useState('');
  const readRegister=cloudConfigured&&user?.active&&(user.role==='owner'||(user.role==='admin'&&user.permissions?.includes('usuarios')));
  useEffect(()=>{
    if(!readRegister){setWorkRegister([]);return;}
    let cancelled=false;
    const load=async()=>{try{const {data,error}=await supabase.rpc('keiko_jornadas_hoy');if(cancelled)return;if(error)throw error;setWorkRegister(Array.isArray(data)?data:[]);setWorkError('');}catch(e){if(!cancelled){setWorkRegister([]);setWorkError(e.message||'No se pudo consultar las jornadas');}}};
    load();const timer=setInterval(load,10000);return()=>{cancelled=true;clearInterval(timer);};
  },[readRegister,user?.id]);

  const [employeeForm,setEmployeeForm]=useState({fullName:'',email:'',password:'',role:'cashier',permissions:['ventas','caja','mesas']});
  const [employeeSaving,setEmployeeSaving]=useState(false);
  const [resetTarget,setResetTarget]=useState(null);
  const [resetPassword,setResetPassword]=useState('');
  const [passwordSaving,setPasswordSaving]=useState(false);
  const [accessSaving,setAccessSaving]=useState(null);
  const [selectedUser,setSelectedUser]=useState(db.users[0]?.id || null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('cashier');
  const [pendingStatus, setPendingStatus] = useState(() => Object.fromEntries(db.users.map(u => [u.id, u.active])));

  const duplicated = useMemo(() => db.users.some(u => u.username === username), [db.users, username]);

  if (cloudConfigured) {
    const allowed = user?.role === 'owner';
    const canCreate=allowed||(user?.active&&user.role==='admin'&&user.permissions?.includes('usuarios'));
    const grantable=PERMISOS_CONFIGURABLES.filter(([id])=>allowed||(user.permissions?.includes(id)&&!['usuarios','tecnico','respaldos'].includes(id)));
    const allowedIds=new Set(grantable.map(([id])=>id));
    const chosen = db.users.find(u => u.id === cloudEditing?.id);
    const changeAccess = async (target,active) => {
      if (!allowed || target.role==='owner' || accessSaving) return;
      if (!window.confirm((active?'Reactivar ':'Desactivar ')+target.name+'? Su historial se conservará.')) return;
      setAccessSaving(target.id);setCloudNotice('');
      try {
        const {data,error}=await supabase.functions.invoke('keiko-admin-users',{body:{action:'set_active',userId:target.id,active}});
        if(error||!data?.ok)throw Error(data?.error||error?.message||'No se pudo modificar el acceso');
        await refreshCloud();
        setCloudNotice(active?'Cuenta reactivada.':'Cuenta desactivada. El historial se conserva.');
      } catch(e){setCloudNotice(e.message);} finally{setAccessSaving(null);}
    };
    const save = async () => {
      if (!allowed || !chosen || chosen.role === 'owner') return;
      try {
        const {error} = await supabase.from('profiles').update({
          permissions: cloudEditing.permissions
        }).eq('id', chosen.id);
        if(error) throw error;
        await refreshCloud();
        setCloudEditing(null);
        setCloudNotice('Permisos guardados en Supabase.');
      } catch(e) {setCloudNotice(e.message);}
    };
    const createEmployee = async () => {
      if (!canCreate || employeeSaving) return;
      setEmployeeSaving(true); setCloudNotice('');
      try {
        const {data,error} = await supabase.functions.invoke('keiko-admin-users',{body:{action:'create',...employeeForm,permissions:employeeForm.permissions.filter(p=>allowedIds.has(p)&&(p!=='tecnico'||employeeForm.role==='admin')),role:employeeForm.role==='admin'?'manager':employeeForm.role}});
        if (error || !data?.ok) throw Error(data?.error || error?.message || 'No se pudo crear la cuenta');
        await refreshCloud();
        setEmployeeForm({fullName:'',email:'',password:'',role:'cashier',permissions:['ventas','caja','mesas']});
        setCloudNotice('Empleado creado correctamente en Supabase.');
      } catch(e) {setCloudNotice('Error al crear: '+e.message);}
      finally {setEmployeeSaving(false);}
    };
    const resetEmployeePassword = async () => {
      if (!allowed || !resetTarget || passwordSaving) return;
      setPasswordSaving(true);setCloudNotice('');
      try {
        const {data,error} = await supabase.functions.invoke('keiko-admin-users',{body:{action:'reset_password',userId:resetTarget,password:resetPassword}});
        if (error || !data?.ok) throw Error(data?.error || error?.message || 'No se pudo cambiar la contraseña');
        setResetTarget(null);setResetPassword('');setCloudNotice('Contraseña del empleado actualizada.');
      } catch(e) {setCloudNotice('Error al cambiar: '+e.message);}
      finally {setPasswordSaving(false);}
    };
    return <>
      <Heading title="Usuarios y permisos" subtitle="Identidades reales de Supabase Auth · permisos independientes por pantalla" />
      {canCreate && <section className="panel narrow">
        <h2>Crear empleado</h2>
        <p className="help">Crea cuentas con permisos individuales. Los administradores pueden conceder únicamente sus permisos operativos; crear administradores, cambiar claves y desactivar cuentas corresponde al dueño.</p>
        <label>Nombre completo<input value={employeeForm.fullName} onChange={e=>setEmployeeForm(f=>({...f,fullName:e.target.value}))}/></label>
        <label>Correo<input type="email" autoComplete="off" value={employeeForm.email} onChange={e=>setEmployeeForm(f=>({...f,email:e.target.value}))}/></label>
        <label>Contraseña inicial (mínimo 12 caracteres)<CampoClave value={employeeForm.password} onChange={e=>setEmployeeForm(f=>({...f,password:e.target.value}))} autoComplete="new-password"/></label>
        <label>Rol<select value={employeeForm.role} onChange={e=>setEmployeeForm(f=>({...f,role:e.target.value,permissions:(PERMISOS_ROL[e.target.value]||[]).filter(p=>allowedIds.has(p))}))}>
          <option value="cashier">Cajera</option>{allowed&&<option value="admin">Administrador</option>}<option value="branch">Sucursal</option><option value="kitchen">Cocina</option><option value="delivery">Delivery</option>
        </select></label>

        <p className="help">Sin sede fija: cada empleado selecciona su sucursal al comenzar la jornada.</p>
        <h3>Permisos operativos y especiales</h3>
        <div className="permission-grid">{grantable.filter(([id])=>id!=='tecnico'||employeeForm.role==='admin').map(([id,label])=><label className="permission-check" key={id}>
          <input type="checkbox" checked={employeeForm.permissions.includes(id)} onChange={e=>setEmployeeForm(f=>({...f,permissions:e.target.checked?[...f.permissions,id]:f.permissions.filter(v=>v!==id)}))}/>{label}
        </label>)}</div>
        <button className="btn primary" disabled={employeeSaving||!employeeForm.email.includes('@')||employeeForm.fullName.trim().length<2||employeeForm.password.length<12} onClick={createEmployee}>{employeeSaving?'Creando...':'Crear usuario'}</button>
      </section>}
      <section className="panel narrow">
        <h2>Cuentas existentes</h2>
        {readRegister&&<><h3>Registro de sede de hoy</h3><p className="help">Última sede confirmada por cada persona durante el día en Venezuela; no indica conexión en tiempo real.</p>{workError?<p className="error" role="alert">{workError}</p>:<div>{db.users.filter(u=>u.active).map(u=>{const j=workRegister.find(w=>w.userId===u.id);return <div key={u.id} className="list-line"><strong>{u.name}</strong><span>{!j?'Sin jornada registrada':j.branchId?(db.branches.find(b=>b.id===j.branchId)?.name||'Sede registrada'):'Administración · sin sede'}{j?.selectedAt&&' · '+new Date(j.selectedAt).toLocaleTimeString('es-VE',{timeZone:'America/Caracas',hour:'2-digit',minute:'2-digit'})}</span></div>})}</div>}</>}
        <p className="help">El alta de una cuenta se realiza en Supabase Auth; aquí el dueño gestiona los perfiles que ya están registrados. Ninguna contraseña se guarda en el navegador.</p>
        {db.users.map(u => <div className="list-line" key={u.id}>
          <div><strong>{u.name}</strong><small>{u.role} · Sin sede fija · {u.active ? 'Activo' : 'Inactivo'}</small></div>
          {allowed && u.role !== 'owner' && <div className="row"><button className="btn muted" onClick={()=>setCloudEditing({id:u.id,active:u.active,permissions:[...(u.permissions||[])]})}>Permisos</button><button className="btn muted" onClick={()=>{setResetTarget(u.id);setResetPassword('')}}>Cambiar clave</button><button className="btn muted" disabled={!!accessSaving} onClick={()=>changeAccess(u,!u.active)}>{accessSaving===u.id?'Guardando…':u.active?'Desactivar acceso':'Reactivar acceso'}</button></div>}
        </div>)}
      </section>
      {resetTarget && <section className="panel narrow"><h2>Cambiar contraseña del empleado</h2><p className="help">Solo el dueño. La contraseña anterior no se muestra ni se necesita.</p><label>Nueva contraseña<CampoClave value={resetPassword} onChange={e=>setResetPassword(e.target.value)} autoComplete="new-password" /></label><div className="row"><button className="btn muted" onClick={()=>{setResetTarget(null);setResetPassword('')}}>Cancelar</button><button className="btn primary" disabled={passwordSaving||resetPassword.length<12} onClick={resetEmployeePassword}>{passwordSaving?'Guardando...':'Guardar nueva clave'}</button></div></section>}
      {cloudEditing && chosen && <section className="panel narrow">
        <h2>Editar permisos de {chosen.name}</h2>

        <p className="help">Estado de acceso: {chosen.active?'Activo':'Inactivo'}. Usa el botón Desactivar/Reactivar de la lista de cuentas.</p>
        <div className="permission-grid">{PERMISOS_CONFIGURABLES.map(([id,label])=><label className="permission-check" key={id}>
          <input type="checkbox" checked={cloudEditing.permissions.includes(id)} onChange={e=>setCloudEditing(s=>({...s,permissions:e.target.checked?[...new Set([...s.permissions,id])]:s.permissions.filter(p=>p!==id)}))}/>{label}
        </label>)}</div>
        <div className="row"><button className="btn muted" onClick={()=>setCloudEditing(null)}>Cancelar</button><button className="btn primary" onClick={save}>Guardar permisos en Supabase</button></div>
      </section>}
      {cloudNotice && <p className="feedback">{cloudNotice}</p>}
    </>;
  }

  return (
    <>
      <Heading title="Usuarios y permisos" subtitle="El dueño controla las cuentas y los accesos del personal." />
      <div className="two-cols">
        <section className="panel">
          <h2>Personal registrado</h2>
          {db.users.map(u => (
            <div className="list-line" key={u.id}>
              <div>
                <strong>{u.name}</strong>
                <small>@{u.username} · {roles[u.role]}</small>
              </div>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={pendingStatus[u.id] ?? u.active}
                  onChange={e => setPendingStatus({ ...pendingStatus, [u.id]: e.target.checked })}
                  disabled={u.id === 'u-owner'}
                />
                {(pendingStatus[u.id] ?? u.active) ? 'Activo' : 'Inactivo'}
              </label>
            </div>
          ))}

          <button className="btn primary" onClick={() => update(s => {
            s.users = s.users.map(user => ({ ...user, active: user.id === 'u-owner' ? true : !!pendingStatus[user.id] }));
            return s;
          })}>
            Guardar cambios
          </button>
        </section>

        <section className="panel">
          <h2>Crear usuario</h2>
          <label>
            Nombre
            <input value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label>
            Usuario
            <input value={username} onChange={e => setUsername(e.target.value)} />
          </label>
          <label>
            Contraseña
            <CampoClave value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <label>
            Rol
            <select value={role} onChange={e => setRole(e.target.value)}>
              <option value="cashier">Cajero</option>
              <option value="admin">Administrador</option>
              <option value="branch">Sucursal</option>
              <option value="kitchen">Cocina</option>
              <option value="owner">Dueño</option>
            </select>
          </label>
          <button
            className="btn primary full"
            disabled={!name.trim() || !username.trim() || !password || duplicated}
            onClick={() => {
              update(s => {
                s.users.push({ id: uid(), name, username, password, role, active: true });
                return s;
              });
              setName('');
              setUsername('');
              setPassword('');
            }}
          >
            Guardar usuario
          </button>
          <p className="help">Solo demostración: las contraseñas se almacenan localmente, sin cifrado seguro. No usar datos reales.</p>
        </section>
      </div>

      <section className="panel">
        <div className="panel-header"><h2>Acceso por pantalla de cada usuario</h2><span className="badge">Permisos individuales</span></div>
        <p className="help">Selecciona a una persona y marca exactamente qué módulos tendrá disponibles. En la versión conectada estos permisos se verifican en servidor.</p>
        <label>Empleado
          <select value={selectedUser || ''} onChange={e=>setSelectedUser(e.target.value)}>
            {db.users.map(u=><option key={u.id} value={u.id}>{u.name} ({u.username})</option>)}
          </select>
        </label>
        {(() => {
          const chosen=db.users.find(u=>u.id===selectedUser);
          if(!chosen)return null;
          return <div className="permission-grid">{PERMISOS_CONFIGURABLES.map(([id,label])=><label className="permission-check" key={id}>
            <input type="checkbox" disabled={chosen.role==='owner'} checked={chosen.role==='owner' || (chosen.permissions || PERMISOS_ROL[chosen.role] || []).includes(id)} onChange={e=>update(s=>{
              const u=s.users.find(x=>x.id===chosen.id);
              const current=u.permissions || PERMISOS_ROL[u.role] || [];
              u.permissions=e.target.checked ? [...new Set([...current,id])] : current.filter(v=>v!==id);
              return s;
            })}/> {label}</label>)}</div>;
        })()}
      </section>
    </>
  );
}
