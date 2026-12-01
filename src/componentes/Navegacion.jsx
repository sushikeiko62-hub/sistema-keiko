/**
 * NAVEGACIÓN Y ACCESO
 * Lista de opciones del menú, inicio de sesión y estructura general.
 */
import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, BookOpen, ChefHat, LayoutDashboard, LogOut, Menu, Package, QrCode, ShoppingCart, Truck, Users, Wallet, X, ScrollText, MonitorUp, Settings, Building2, ChartColumn, ClipboardCheck, UtensilsCrossed } from 'lucide-react';
import { canAccess, moneyBs, useApp } from '../store';
import { hayTasaVerificada } from '../servicios/tasaBCV';

import logoKeiko from '../assets/keiko-logo.png';
import Dashboard from '../paginas/PanelPrincipal';
import Sales from '../paginas/Ventas';
import Cash from '../paginas/Caja';
import MenuManager from '../paginas/MenuProductos';
import Tables from '../paginas/MesasQR';
import Kitchen from '../paginas/Cocina';
import DeliveryAdmin from '../paginas/Delivery';
import Branch from '../paginas/Sucursal';
import UsersPage from '../paginas/Usuarios';
import SettingsPage from '../paginas/Configuraciones';
import StaffPage from '../paginas/Personal';
import EmployeeMenu from '../paginas/MenuEmpleados';
import ReportsPage from '../paginas/Reportes';
import BranchesPage from '../paginas/Sucursales';
import RecipesPage from '../paginas/Recetas';

// OPCIONES DEL MENÚ: la vista previa ahora se abre en una pestaña aparte.
const nav = [
  { id: 'principal', label: 'Panel principal', icon: LayoutDashboard },
  { id: 'ventas', label: 'Ventas', icon: ShoppingCart },
  { id: 'caja', label: 'Caja', icon: Wallet },
  { id: 'menu', label: 'Menú', icon: BookOpen },
  { id: 'mesas', label: 'Mesas y QR', icon: QrCode },
  { id: 'cocina', label: 'Cocina', icon: ChefHat },
  { id: 'delivery', label: 'Delivery', icon: Truck },
  { id: 'sucursal', label: 'Sucursal', icon: Package },
  { id: 'recetas', label: 'Recetas', icon: ScrollText },
  { id: 'empleados', label: 'Personal y nómina', icon: ClipboardCheck },
  { id: 'consumos', label: 'Menú empleados', icon: UtensilsCrossed },
  { id: 'reportes', label: 'Reportes', icon: ChartColumn },
  { id: 'sucursales', label: 'Sucursales', icon: Building2 },
  { id: 'usuarios', label: 'Usuarios', icon: Users },
  { id: 'configuraciones', label: 'Configuraciones', icon: Settings }
];

function Login() {
  const { login } = useApp();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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

        <form onSubmit={async e=>{e.preventDefault();try{await login(username,password);navigate('/principal');setError('')}catch(err){setError(err.message)}}}>
          <label>
            Correo electrónico
            <input value={username} onChange={e => setUsername(e.target.value)} type="email" autoComplete="username" />
          </label>
          <label>
            Contraseña
            <input value={password} type="password" onChange={e => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn primary full">
            Iniciar sesión
          </button>
        </form>

      </div>
    </div>
  );
}

export default function Shell() {
  const { db, user, logout, bcvStatus, loading, syncError } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth > 780);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const onEscape = event => { if (event.key === 'Escape') setSidebarOpen(false); };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, []);

  if(loading)return <div className="login-screen">Conectando con Supabase...</div>;
  if(!user)return <Login />;

  const path = location.pathname.split('/')[1] || 'principal';
  if (!canAccess(user, path)) {
    return <Navigate to={'/' + (nav.find(n => canAccess(user,n.id))?.id || 'sin-acceso')} replace />;
  }

  const openPreview = () => window.open('/vista-previa', '_blank', 'noopener,noreferrer');
  const readyCount = db.orders.filter(o => o.status === 'ready').length;

  return (
    <div className={'app-shell ' + (sidebarOpen ? 'sidebar-open' : 'sidebar-collapsed')}>
      <aside id="keiko-navigation" className={'sidebar ' + (sidebarOpen ? 'show' : 'hide')}>
        <div className="brand">
          <img src={logoKeiko} alt="Keiko Sushi CCS" className="brand-logo" />
          <div className="brand-copy">
            <strong>KEIKO <span>SUSHI CCS</span></strong>
            <small>RESTAURANT OS</small>
          </div>
          <button className="icon-button close-nav" onClick={() => setSidebarOpen(false)} title="Cerrar menú lateral" aria-label="Cerrar menú lateral">
            <X size={20} />
          </button>
        </div>

        <div className="nav-label">ESPACIO DE TRABAJO</div>
        <nav>
          {nav.filter(n => canAccess(user, n.id)).map(n => (
            <button
              type="button"
              key={n.id}
              onClick={() => { navigate('/' + n.id); if (window.innerWidth <= 780) setSidebarOpen(false); }}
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
          <div className="profile">
            <div className="avatar">{user.name[0]}</div>
            <div>
              <strong>{user.name}</strong>
              <small>{user.role==='owner'?'Dueño':'Empleado'}</small>
            </div>
          </div>
          <button className="nav-link logout" onClick={async () => { try { await logout(); navigate('/'); } catch (e) { console.error('No se pudo cerrar sesión sin guardar los datos.'); } }}>
            <LogOut size={18} /> Cerrar sesión
          </button>
        </div>
      </aside>

      {sidebarOpen && <button type="button" className="nav-backdrop" aria-label="Cerrar menú" onClick={() => setSidebarOpen(false)} />}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <img className="topbar-logo" src={logoKeiko} alt="Logo de Sushi Keiko" />
            <button className="icon-button menu-toggle" onClick={() => setSidebarOpen(v => !v)} aria-expanded={sidebarOpen} aria-controls="keiko-navigation" aria-label="Abrir o cerrar menú">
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
              BCV: {hayTasaVerificada(db.settings) ? moneyBs(db.settings.bsPerUsd) : bcvStatus === 'consultando' ? 'Consultando...' : 'Sin tasa'}
            </span>
            <span className={'online ' + (syncError ? 'connection-error' : '')}><i /> {syncError ? 'Sin sincronizar' : 'Supabase'}</span>
            <button className="ready-bell" title="Abrir vista previa" onClick={openPreview}>
              <Bell size={19} />
              {readyCount > 0 && <span>{readyCount}</span>}
            </button>
            <span className="avatar small">{user.name[0]}</span>
          </div>
        </header>

        <main>
          {syncError&&<div className="error" role="alert">{syncError}</div>}
          <Routes>
            <Route path="/principal" element={<Dashboard />} />
            <Route path="/ventas" element={<Sales />} />
            <Route path="/caja" element={<Cash />} />
            <Route path="/menu" element={<MenuManager />} />
            <Route path="/mesas" element={<Tables />} />
            <Route path="/cocina" element={<Kitchen />} />
            <Route path="/delivery" element={<DeliveryAdmin />} />
            <Route path="/sucursal" element={<Branch />} />
            <Route path="/recetas" element={<RecipesPage />} />
            <Route path="/usuarios" element={<UsersPage />} />
            <Route path="/configuraciones" element={<SettingsPage />} />
            <Route path="/empleados" element={<StaffPage />} />
            <Route path="/consumos" element={<EmployeeMenu />} />
            <Route path="/reportes" element={<ReportsPage />} />
            <Route path="/sucursales" element={<BranchesPage />} />
            <Route path="*" element={<Navigate to="/principal" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
