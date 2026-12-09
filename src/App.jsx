/**
 * RUTAS PRINCIPALES DEL SISTEMA.
 * Cada pantalla está en su propio archivo dentro de paginas/.
 */
import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';

const Shell = lazy(() => import('./componentes/Navegacion'));
const PublicMenu = lazy(() => import('./paginas/MenuPublico'));
const PublicOrderPreview = lazy(() => import('./paginas/VistaPedidosPublica'));
const EstadoNube = lazy(() => import('./paginas/EstadoNube'));
const SolicitarRecuperacion = lazy(() => import('./paginas/RecuperarClave').then(m => ({ default: m.SolicitarRecuperacion })));
const RestablecerClave = lazy(() => import('./paginas/RecuperarClave').then(m => ({ default: m.RestablecerClave })));

function LoadingModule() {
  return <div className="login-screen"><div className="login-card" role="status">Cargando módulo…</div></div>;
}

// Las rutas de mesa, delivery y vista previa no exigen iniciar sesión.
export default function App() {
  return (
    <Suspense fallback={<LoadingModule />}>
    <Routes>
      <Route path="/estado-nube" element={<EstadoNube />} />
      <Route path="/recuperar-clave" element={<SolicitarRecuperacion />} />
      <Route path="/restablecer-clave" element={<RestablecerClave />} />
      <Route path="/pedido/:tableId" element={<PublicMenu />} />
      <Route path="/delivery/pedir" element={<PublicMenu delivery />} />
      <Route path="/vista-previa" element={<PublicOrderPreview />} />
      <Route path="/*" element={<Shell />} />
    </Routes>
    </Suspense>
  );
}
