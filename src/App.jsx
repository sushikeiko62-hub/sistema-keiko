/**
 * RUTAS PRINCIPALES DEL SISTEMA.
 * Cada pantalla está en su propio archivo dentro de paginas/.
 */
import { Route, Routes } from 'react-router-dom';
import Shell from './componentes/Navegacion';
import PublicMenu from './paginas/MenuPublico';
import PublicOrderPreview from './paginas/VistaPedidosPublica';
import EstadoNube from './paginas/EstadoNube';
import { SolicitarRecuperacion, RestablecerClave } from './paginas/RecuperarClave';

// Las rutas de mesa, delivery y vista previa no exigen iniciar sesión.
export default function App() {
  return (
    <Routes>
      <Route path="/estado-nube" element={<EstadoNube />} />
      <Route path="/recuperar-clave" element={<SolicitarRecuperacion />} />
      <Route path="/restablecer-clave" element={<RestablecerClave />} />
      <Route path="/pedido/:tableId" element={<PublicMenu />} />
      <Route path="/delivery/pedir" element={<PublicMenu delivery />} />
      <Route path="/vista-previa" element={<PublicOrderPreview />} />
      <Route path="/*" element={<Shell />} />
    </Routes>
  );
}
