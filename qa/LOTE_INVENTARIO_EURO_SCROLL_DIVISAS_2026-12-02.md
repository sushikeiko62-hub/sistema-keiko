# Lote de correcciones V4 — inventario, EUR/BCV, navegación y divisas

Estado: **BORRADOR DE REVISIÓN, NO APTO PARA PRODUCCIÓN**. No ejecutar migraciones ni fusionar a main antes de las pruebas de integración.

## Hallazgos confirmados
- El inventario ya está implementado dentro de la ruta `/sucursal` (`src/paginas/Sucursal.jsx`), pero el menú decía «Sucursal». Existen movimientos, entradas, mermas y cierre físico.
- El menú lateral dejaba la sección inferior fuera de una zona de scroll coherente en pantallas bajas.
- El servicio `src/servicios/tasaBCV.js` lee USD/VES; el campo persistido se llama `settings.bsPerUsd`, y la conversión, pagos, caja y operaciones SQL siguen calculando con ese campo.
- No existe página específica de compra/venta de dólares ni un libro mayor separado de divisas en el estado principal.

## Trabajo confirmado de este branch
- Etiqueta de inventario visible sin cambiar permisos existentes.
- Scroll vertical del menú lateral independiente de la pantalla principal, incluidos los controles inferiores.

## Pendientes bloqueantes para publicar

### Inventario
- Unificar y auditar existencias centrales y por sucursal, transferencias, cantidades mínimas, entradas por compras, mermas y consumos confirmados por receta.
- Comprobar que pedidos y delivery reduzcan stock **una sola vez** después de confirmación del evento relevante, sin descontar por pedidos cancelados.
- Autorización de movimientos y cierres del lado del servidor, historial e informes y pruebas entre dispositivos.

### Euro BCV
- Migrar de USD/VES a **EUR/VES** de extremo a extremo: proveedor de datos con fuente y fecha, visualización, pagos mixtos, vuelto, caja, reportes, nómina y funciones/migraciones PostgreSQL.
- Distinguir la unidad de precio base de productos de las divisas de efectivo para NO reinterpretar datos históricos USD como EUR sin estrategia explícita y migración comprobada.
- Guardar tasa y fecha efectivamente usadas por operación. Si el proveedor falla: mostrar error, conservar último valor identificado como vencido y permitir un valor manual únicamente con autorización y registro auditado.
- Validar el comportamiento con pruebas reproducibles de conversión/rounding y operaciones existentes.

### Compra y venta de dólares
- Panel de **Administración general**, solo dueño y usuarios específicamente autorizados; no incluir préstamos ni «me debe».
- Compra: importe USD recibido, Bs pagados, tasa efectiva propia de la operación (Bs/USD), persona/contraparte, sucursal, fecha, comprobante opcional; descuenta Bs **realmente disponibles** en caja/banco y aumenta USD.
- Venta: registra USD entregados y Bs recibidos; descuenta USD disponibles y suma Bs realmente recibidos.
- Saldos por ubicación/medio y libro de movimientos; operaciones atómicas sin saldo negativo, prevención de duplicados, auditoría, informes.
- El tipo EUR/VES de ventas del restaurante es distinto de la tasa Bs/USD propia de cada operación de divisas. No mezclar cajas ni considerar pedido pendiente como dinero recibido.

## Validación exigida
Build/CI, permisos, pruebas de inventario por sucursales, conciliación de caja, EUR/VES y divisas, scroll con mouse y táctil, y recorrido completo de cobro/entrega/cancelación. Sin publicación automática de este borrador.


### Alta y administración de usuarios desde la cuenta del dueño
- En `/usuarios` permitir que el dueño autenticado cree cuentas reales de Supabase Auth desde el panel, con nombre, correo, rol, sucursal y permisos por pantalla. Prohibir el alta de otro dueño sin un procedimiento de seguridad independiente.
- No utilizar `auth.admin` desde el navegador, ni incluir claves secretas/service_role en Vite. La operación debe pasar por un servicio administrativo protegido que valide JWT y rol de dueño en el servidor, con comprobación de permisos y registro de auditoría.
- Crear Auth y perfil de forma consistente; definir compensación segura si falla cualquiera de las dos operaciones. No almacenar contraseñas en `profiles`, `keiko_app_state` o el frontend.
- Usar contraseña inicial temporal con campo mostrar/ocultar y forzar cambio al primer ingreso, o invitación segura cuando el correo SMTP esté operativo.
- Posibilitar activación/desactivación, reasignación de permisos/sucursal y restablecimiento administrativo sin revelar contraseña anterior; evitar elevar privilegios de forma involuntaria.
- Verificar por pruebas: creación con rol de cajero, rechazo sin rol de dueño, correo duplicado, sesión del dueño conservada al crear otro usuario, RLS y operaciones que no debe ejecutar el empleado.
