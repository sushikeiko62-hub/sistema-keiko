/**
 * Alta de personal y configuración del negocio.
 * Aquí el dueño controla usuarios, permisos básicos y ajustes generales.
 */
import { useMemo, useState } from 'react';
import { ExternalLink, Settings } from 'lucide-react';
import { roles } from '../roles';
import { PANTALLAS, PERMISOS_ROL } from '../permisos';
import { moneyBs, uid, useApp } from '../store';
import { hayTasaVerificada, tasaPuedeEstarDesactualizada } from '../servicios/tasaBCV';
import { Heading } from '../componentes/Comunes';

export default function UsersPage() {
  const { db, update, cloudConfigured } = useApp();
  const [selectedUser,setSelectedUser]=useState(db.users[0]?.id || null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('cashier');
  const [pendingStatus, setPendingStatus] = useState(() => Object.fromEntries(db.users.map(u => [u.id, u.active])));

  const duplicated = useMemo(() => db.users.some(u => u.username === username), [db.users, username]);

  if (cloudConfigured) return <>
    <Heading title="Usuarios y permisos" subtitle="Identidades reales de Supabase Auth" />
    <section className="panel narrow">
      <h2>Cuentas autorizadas</h2>
      <p className="help">Esta etapa conecta la lectura de perfiles reales. El alta, baja y modificación de permisos aún requieren un flujo seguro de administración; no se crearán cuentas con contraseñas locales.</p>
      {db.users.map(u => <div className="list-line" key={u.id}>
        <strong>{u.name}</strong><span>{u.role} · {u.active ? 'Activo' : 'Inactivo'}</span>
      </div>)}
    </section>
  </>;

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
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} />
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
          return <div className="permission-grid">{PANTALLAS.map(([id,label])=><label className="permission-check" key={id}>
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