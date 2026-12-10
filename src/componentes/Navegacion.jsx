/**
 * NAVEGACIÓN Y ACCESO
 * Lista de opciones del menú, inicio de sesión y estructura general.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { avisadorMesa, detectarNuevosPedidosMesa } from '../lib/avisosMesa';
import {sedesAutorizadas,esAdministrador,PANELES_SEDE,PANELES_CENTRALES} from '../lib/jornada';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, KeyRound, BookOpen, ChefHat, LayoutDashboard, LogOut, Menu, Package, QrCode, ShoppingCart, Truck, Users, Wallet, X, ScrollText, MonitorUp, Settings, Building2, ChartColumn, ClipboardCheck, UtensilsCrossed } from 'lucide-react';
import { canAccess, moneyBs, useApp } from '../store';
import { hayTasaVerificada } from '../servicios/tasaBCV';
import { roles } from '../roles';
import logoKeiko from '../assets/keiko-logo.png';
import CampoClave from './CampoClave';
import OfflineOwnerReview from './OfflineOwnerReview';
import {OfflineReview} from './OfflineCashPanel';

// Each workspace screen is loaded only when its route is opened.
const Dashboard = lazy(() => import('../paginas/PanelPrincipal'));
const Sales = lazy(() => import('../paginas/Ventas'));
const Cash = lazy(() => import('../paginas/Caja'));
const MenuManager = lazy(() => import('../paginas/MenuProductos'));
const Tables = lazy(() => import('../paginas/MesasQR'));
const Kitchen = lazy(() => import('../paginas/Cocina'));
const Comandas = lazy(() => import('../paginas/Comandas'));
const DeliveryAdmin = lazy(() => import('../paginas/Delivery'));
const Branch = lazy(() => import('../paginas/Sucursal'));
const UsersPage = lazy(() => import('../paginas/Usuarios'));
const SettingsPage = lazy(() => import('../paginas/Configuraciones'));
const StaffPage = lazy(() => import('../paginas/Personal'));
const EmployeeMenu = lazy(() => import('../paginas/MenuEmpleados'));
const ReportsPage = lazy(() => import('../paginas/Reportes'));
const BranchesPage = lazy(() => import('../paginas/Sucursales'));
const RecipesPage = lazy(() => import('../paginas/Recetas'));
const MiCuenta = lazy(() => import('../paginas/MiCuenta'));
const Divisas = lazy(() => import('../paginas/Divisas'));
const PanelTecnico = lazy(() => import('../paginas/PanelTecnico'));
const Gastos = lazy(() => import('../paginas/Gastos'));
const MisDelivery = lazy(() => import('../paginas/MisDelivery'));
const NominaSemanal = lazy(() => import('./NominaSemanal'));
const Respaldos = lazy(() => import('../paginas/Respaldos'));

// OPCIONES DEL MENÚ: la vista previa ahora se abre en una pestaña aparte.
const nav = [
  { id: 'principal', label: 'Panel principal', icon: LayoutDashboard },
  { id: 'ventas', label: 'Ventas', icon: ShoppingCart },
  { id: 'caja', label: 'Caja', icon: Wallet },
  { id: 'menu', label: 'Menú', icon: BookOpen },
  { id: 'mesas', label: 'Mesas y QR', icon: QrCode },
  { id: 'cocina', label: 'Cocina', icon: ChefHat },
  { id: 'comandas', label: 'Historial de comandas', icon: ClipboardCheck },
  { id: 'mis-delivery', label: 'Mis pedidos asignados', icon: Truck },
  { id: 'delivery', label: 'Delivery', icon: Truck },
  { id: 'sucursal', label: 'Inventario', icon: Package },
  { id: 'recetas', label: 'Recetas', icon: ScrollText },
  { id: 'empleados', label: 'Personal y asistencia', icon: ClipboardCheck },
  { id: 'nomina', label: 'Nómina semanal', icon: Wallet },
  { id: 'vales', label: 'Vales y adelantos', icon: Wallet },
  { id: 'consumos', label: 'Menú empleados', icon: UtensilsCrossed },
  { id: 'reportes', label: 'Reportes', icon: ChartColumn },
  { id: 'divisas', label: 'Compra y venta de dólares', icon: Wallet },
  { id: 'sucursales', label: 'Sucursales', icon: Building2 },
  { id: 'usuarios', label: 'Usuarios', icon: Users },
  { id: 'configuraciones', label: 'Configuraciones', icon: Settings },
  { id: 'gastos', label: 'Gastos y compras', icon: Wallet },
  { id: 'cuentas-por-pagar', label: 'Cuentas por pagar', icon: ScrollText },
  { id: 'respaldos', label: 'Respaldos y seguridad', icon: Package },
  { id: 'tecnico', label: 'Panel técnico privado', icon: KeyRound }
];

function Login() {
  const { login, cloudState, cloudConfigured } = useApp();
  const navigate = useNavigate();
  const [mode,setMode]=useState('worker');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  return (
    <div className="login-screen">
      <div className="login-card">
        <img src={logoKeiko} alt="Logo de Keiko Sushi CCS" className="login-logo" />
        <div className="eyebrow">PLATAFORMA DE GESTIÓN</div>
        <h1>
          Bienvenido a
          <span>Sushi Keiko</span>
        </h1>
        <p>Controla tu restaurante desde un solo lugar.</p>

        <div className="login-modes" role="group" aria-label="Modalidad de acceso">
          <button type="button" className={'btn '+(mode==='worker'?'primary':'muted')} aria-pressed={mode==='worker'} disabled={sending} onClick={()=>setMode('worker')}>Trabajador</button>
          <button type="button" className={'btn '+(mode==='admin'?'primary':'muted')} aria-pressed={mode==='admin'} disabled={sending} onClick={()=>setMode('admin')}>Administrador</button>
        </div>
        <p className="help">{mode==='admin'?'Acceso administrativo sin sede, según el rol de tu cuenta.':'Después de verificar tu cuenta, confirma la sede de tu jornada.'}</p>
        <form onSubmit={async e => {
          e.preventDefault();
          setSending(true);
          try {
            if (await login(username, password,mode)) { navigate('/principal'); setError(''); }
            else setError('No se pudo iniciar sesión. Revisa las credenciales y permisos de Supabase.');
          } catch (e) { setError(e.message); }
          finally { setSending(false); setPassword(''); }
        }}>
          <label>
            Correo de Supabase
            <input value={username} type="email" onChange={e => setUsername(e.target.value)} autoComplete="username" required />
          </label>
          <label>
            Contraseña
            <CampoClave value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <button type="button" className="password-inline-link" onClick={() => navigate("/recuperar-clave", { state: { email: username } })}>¿Olvidaste tu contraseña?</button>
          {(error || cloudState.error) && <div className="error">{error || cloudState.error}</div>}
          <button className="btn primary full" disabled={sending || cloudState.loading || !cloudConfigured}>
            {sending ? "Verificando…" : mode==="admin"?"Entrar como administrador":"Iniciar sesión"}
          </button>
        </form>


        {!cloudConfigured && !import.meta.env.DEV && <p className="error">Falta configurar Supabase: no se habilita acceso de demostración en producción.</p>}
        {cloudConfigured && <p className="help">Inicio de sesión real con Supabase. Las operaciones de caja, ventas, cocina, inventario y delivery verifican permisos en Supabase.</p>}
      </div>
    </div>
  );
}

function SeleccionJornada({user,branches,seleccionarJornada,logout}){
 const [branch,setBranch]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const confirm=async(mode,id=null)=>{if(busy)return;setBusy(true);setError('');try{await seleccionarJornada(mode,id);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const options=sedesAutorizadas(user,branches);
 return <div className="login-screen"><div className="login-card"><img src={logoKeiko} alt="Keiko Sushi CCS" className="login-logo"/><h1>Selecciona tu sede</h1><p>¿En qué sede trabajas hoy?</p><label>Sede de trabajo<select value={branch} onChange={e=>setBranch(e.target.value)}><option value="">Selecciona sede autorizada</option>{options.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label><button className="btn primary full" disabled={!branch||busy} onClick={()=>confirm('worker',branch)}>Confirmar sede</button>{esAdministrador(user)&&<button className="btn muted full" disabled={busy} onClick={()=>confirm('admin')}>Administrador · sin sede</button>}{!options.length&&<p className="error">No hay una sede activa autorizada. Contacta al dueño.</p>}{error&&<p className="error">{error}</p>}<button className="btn muted full" onClick={logout}>Cerrar sesión</button></div></div>;
}
export default function Shell() {
  const { offline, db, user, logout, jornada, seleccionarJornada, bcvStatus, cloudConfigured, cloudState } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(()=>window.innerWidth>900);
  const [branchBusy,setBranchBusy]=useState(false),[branchError,setBranchError]=useState('');
  const changeBranch=async(id)=>{if(branchBusy)return;setBranchBusy(true);setBranchError('');try{await seleccionarJornada('admin',id||null);}catch(e){setBranchError(e.message);}finally{setBranchBusy(false);}};
  const location = useLocation();
  const navigate = useNavigate();

  // Mantener las alertas de mesa activas aunque se cambie de pantalla.
  const vistosSonido = useRef(new Set());
  const identidadSonido = user?.id || null;
  const sedeSonido = jornada?.branchId || null;
  const puedeSonar = !!(user && sedeSonido && canAccess(user,'ventas'));
  useEffect(() => {
    const desbloquear = () => { void avisadorMesa.desbloquear(); };
    const eventos = ['pointerdown','touchend','keydown','click'];
    eventos.forEach(e => window.addEventListener(e, desbloquear, true));
    return () => eventos.forEach(e => window.removeEventListener(e, desbloquear, true));
  }, []);
  useEffect(() => {
    vistosSonido.current.clear();
    avisadorMesa.limpiar();
  }, [identidadSonido]);
  useEffect(() => {
    if (!puedeSonar) { avisadorMesa.limpiar(); return; }
    const nuevas = detectarNuevosPedidosMesa(db.orders, vistosSonido.current, sedeSonido);
    nuevas.forEach(o => vistosSonido.current.add(o.id));
    if (nuevas.length) avisadorMesa.avisar();
  }, [db.orders, identidadSonido, sedeSonido, puedeSonar]);

  if (cloudConfigured && cloudState.loading) return <div className="login-screen"><div className="login-card">Conectando Sushi Keiko a Supabase…</div></div>;
  if (!user) return <Login />;
  if(!jornada)return <SeleccionJornada key={user.id} user={user} branches={db.branches} seleccionarJornada={seleccionarJornada} logout={logout}/>;

  const path = location.pathname.split('/')[1] || 'principal';
  if(offline?.enabled&&!cloudState.ready&&user.role==='cashier'&&path!=='ventas')return <Navigate to="/ventas" replace/>;
  if(path==='proveedores')return <Navigate to={canAccess(user,'gastos')?'/gastos':'/principal'} replace/>;
  if (path !== 'mi-cuenta' && path!=='sin-acceso' && !canAccess(user, path)) {
    return <Navigate to={'/' + (nav.find(n => canAccess(user,n.id))?.id || 'sin-acceso')} replace />;
  }

  const openPreview = () => window.open('/vista-previa', '_blank', 'noopener,noreferrer');
  const readyCount = db.orders.filter(o => o.status === 'ready').length;

  return (
    <div className={'app-shell ' + (sidebarOpen ? 'sidebar-open' : 'sidebar-collapsed')}>
      <aside className={'sidebar ' + (sidebarOpen ? 'show' : 'hide')}>
        <div className="brand">
          <img src={logoKeiko} alt="Keiko Sushi CCS" className="brand-logo" />
          <div className="brand-copy">
            <strong>KEIKO <span>SUSHI CCS</span></strong>
            <small>RESTAURANT OS</small>
          </div>
          <button className="icon-button close-nav" onClick={() => setSidebarOpen(false)} title="Cerrar menú lateral">
            <X size={20} />
          </button>
        </div>

        <div className="nav-label">ESPACIO DE TRABAJO</div>
        <nav>
          {nav.filter(n => canAccess(user, n.id)).map(n => (
            <button
              type="button"
              key={n.id}
              onClick={() => {navigate('/' + n.id);if(window.innerWidth<=900)setSidebarOpen(false);}}
              className={'nav-link ' + (path === n.id ? 'selected' : '')}
            >
              <n.icon size={19} />
              {n.label}
            </button>
          ))}

          <button type="button" className="nav-link" onClick={openPreview}>
            <MonitorUp size={19} />
            Vista previa
          </button>
        </nav>

        <div className="sidebar-bottom">
          <button type="button" className="nav-link account-link" onClick={() => navigate('/mi-cuenta')}><KeyRound size={18} /> Mi cuenta · Cambiar contraseña</button>
          <div className="profile">
            <div className="avatar">{user.name[0]}</div>
            <div>
              <strong>{user.name}</strong>
              <small>{roles[user.role]} · {jornada.branchId?db.branches.find(b=>b.id===jornada.branchId)?.name||jornada.branchId:'Acceso administrativo'}</small>
            </div>
          </div>
          <button className="nav-link logout" onClick={() => { logout(); navigate('/'); }}>
            <LogOut size={18} /> Cerrar sesión
          </button>
        </div>
      </aside>

      {sidebarOpen&&<button className="mobile-nav-scrim" aria-label="Cerrar menú" onClick={()=>setSidebarOpen(false)}/>}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <img className="topbar-logo" src={logoKeiko} alt="Logo de Sushi Keiko" />
            <button className="icon-button menu-toggle" onClick={() => setSidebarOpen(v => !v)} aria-label="Abrir o cerrar menú">
              <Menu size={23} />
            </button>
            <div className="breadcrumbs">
              <span>{db.settings.businessName}</span>
              <b>/</b>
              <strong>{nav.find(n => n.id === path)?.label || 'Panel'}</strong>
            </div>
          </div>

          <div className="top-actions">
            <span className="header-rate" title={db.settings.bcvRateMeta?.fuente || 'Tasa aún no sincronizada'}>
              Euro BCV: {hayTasaVerificada(db.settings) ? moneyBs(db.settings.bsPerUsd) : bcvStatus === 'consultando' ? 'Consultando...' : 'Sin tasa'}
            </span>
            <span className="online"><i /> {offline?.enabled&&jornada?.branchId?({checking:'Comprobando nube',connected:'Nube conectada',offline:'Sin conexión',syncing:'Sincronizando',conflict:'Revisión requerida',blocked:'Sincronización bloqueada'}[offline.state.status]+' · '+offline.state.pending+' pendientes'):(cloudConfigured ? (cloudState.error ? 'Error de nube' : 'Nube conectada · ' + (user?.name || 'Usuario')) : 'Demostración local')}</span>
            <button className="ready-bell" title="Abrir vista previa" onClick={openPreview}>
              <Bell size={19} />
              {readyCount > 0 && <span>{readyCount}</span>}
            </button>
            <span className="avatar small">{user.name[0]}</span>
          </div>
        </header>

        <main>
          {cloudState.error && <div className="error" role="alert">{cloudState.error}</div>}
          {offline?.enabled&&offline.state.pending>0&&path!=='ventas'&&<section className="panel"><h2>Operaciones pendientes: {offline.state.pending}</h2><OfflineReview key={user.id+'-'+jornada.branchId} offline={offline}/></section>}
          {path==='respaldos'&&<OfflineOwnerReview key={user.id} enabled={offline?.enabled} user={user}/>}
          <section className="work-branch-bar"><strong>{PANELES_CENTRALES.includes(path)?'Administración central · ambas sedes':jornada.branchId?db.branches.find(b=>b.id===jornada.branchId)?.name||jornada.branchId:'Administración · sin sede'}</strong>{jornada.mode==='admin'&&PANELES_SEDE.includes(path)&&<label>Sede para operar <select value={jornada.branchId||''} disabled={branchBusy} onChange={e=>changeBranch(e.target.value)}><option value="">Sin sede</option>{sedesAutorizadas(user,db.branches).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}{branchError&&<p className="error" role="alert">{branchError}</p>}</section>
          {PANELES_SEDE.includes(path)&&!jornada.branchId?<section className="panel"><h2>Selecciona una sede para operar</h2><p>Elige una sede autorizada arriba para realizar operaciones de este módulo.</p></section>:<Suspense fallback={<section className="panel" role="status">Cargando módulo…</section>}><Routes key={jornada.branchId||'admin'}>
            <Route path="/principal" element={<Dashboard />} />
            <Route path="/ventas" element={<Sales />} />
            <Route path="/caja" element={<Cash />} />
            <Route path="/menu" element={<MenuManager />} />
            <Route path="/mesas" element={<Tables />} />
            <Route path="/cocina" element={<Kitchen />} />
            <Route path="/comandas" element={<Comandas />} />
            <Route path="/mis-delivery" element={<MisDelivery />} />
            <Route path="/delivery" element={<DeliveryAdmin />} />
            <Route path="/sucursal" element={<Branch />} />
            <Route path="/recetas" element={<RecipesPage />} />
            <Route path="/usuarios" element={<UsersPage />} />
            <Route path="/configuraciones" element={<SettingsPage />} />
            <Route path="/gastos" element={<Gastos />} />
            <Route path="/cuentas-por-pagar" element={<Gastos key="deudas" vista="deudas"/>} />
            <Route path="/nomina" element={<NominaSemanal key="nomina" vista="nomina"/>} />
            <Route path="/vales" element={<NominaSemanal key="vales" vista="vales"/>} />
            <Route path="/respaldos" element={<Respaldos/>} />
            <Route path="/tecnico" element={<PanelTecnico />} />
            <Route path="/mi-cuenta" element={<MiCuenta />} />
            <Route path="/empleados" element={<StaffPage />} />
            <Route path="/consumos" element={<EmployeeMenu />} />
            <Route path="/reportes" element={<ReportsPage />} />
            <Route path="/divisas" element={<Divisas />} />
            <Route path="/sucursales" element={<BranchesPage />} />
            <Route path="/sin-acceso" element={<p className="error">No tienes pantallas autorizadas. Contacta al dueño.</p>} />
            <Route path="*" element={<Navigate to="/principal" replace />} />
          </Routes></Suspense>}
        </main>
      </div>
    </div>
  );
}
