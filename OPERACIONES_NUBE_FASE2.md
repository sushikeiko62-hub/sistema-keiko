# Sushi Keiko — Etapa 2: operaciones en PostgreSQL (desarrollo)

**Estado:** migraciones 202612020002, 202612020003 y 202612020004 aplicadas en el proyecto Supabase de desarrollo. Interfaces integradas en la rama `feature/nube-pantallas-fase1` antes de fusionar a `main`.

## Operaciones enlazadas al servidor

- **Caja:** apertura única por sucursal, movimientos de efectivo, cierre manual.
- **Ventas:** pedido local, edición antes del pago, anulación administrativa y cobro mixto.
- **Cocina:** aprobado → preparando → listo; la cajera marca entregado.
- **Inventario:** entradas, salidas, merma pesada, alta de ingrediente, cierre de existencias; consumo de recetas en venta.
- **Delivery:** asignación a repartidor de pedidos de delivery listos, viaje entregado y carrera adicional con tarifa definida por el propietario.
- **Personal:** alta, asistencia, consumo de empleado al precio normal con segundo inicio de sesión del administrador, y nómina por periodo con descuentos al liquidar.
- **Usuarios:** el dueño asigna permisos y sucursal a perfiles Auth *existentes*; no se crean contraseñas ni usuarios Auth desde el navegador.

Los cambios operativos se ejecutan mediante `keiko_operate`, `keiko_employee_operate` (con JWT de usuario activo), bloqueando una fila central con `FOR UPDATE`, verificando permisos de pantalla y sucursal y guardando comprobantes de idempotencia. La pantalla nunca envía un precio ni descuento de ingrediente como autoridad final: PostgreSQL vuelve a calcular recetas, stocks, pago y cambio en efectivo. Autorizaciones de anulación y compras a empleados usan un cliente Auth aislado con la identidad del administrador.

## Pruebas SQL que se realizaron (dentro de `BEGIN; ... ROLLBACK;`)

1. Apertura de caja, creación de pedido, cobro con vuelto USD, descuento de receta, merma y estado de cocina — superadas.
2. Alta temporal de empleado, consumo y nómina con descuento de Bs 500 sobre salario Bs 1.000 — superadas.
3. Perfil temporal con rol sucursal: puede ajustar su propio stock, pero **no** abrir caja — superada.
4. Después de cada prueba, se comprobó que la base conservaba 0 pedidos, 0 cajas abiertas y 0 recibos transaccionales de prueba.

**Estos ensayos con rollback verifican la lógica SQL, pero no sustituyen pruebas end-to-end con cuentas reales ni operaciones simultáneas de dos dispositivos.**

## Pendiente antes de operación comercial

- Probar interfaz completa con 1 cuenta real por rol y sucursal y hacer auditoría de permisos/RLS.
- Sustituir el estado JSON compartido por tablas de operación normalizadas por sucursal para escalar y auditar ventas y caja a largo plazo. Las tablas `orders`/`payments` existentes todavía no son el libro de esta interfaz.
- Validar periodos de nómina, reglas laborales, anticipos salariales y comprobantes antes de pagar salarios reales.
- Captura de pago móvil en Storage privado, referencia obligatoria configurable y confirmación de banco.
- Resolver permisos especiales y cierres con firma/segunda autorización donde corresponda.
- Conectar menú de delivery a orden automática (hoy prepara WhatsApp), flujos de mensajería, y sincronización offline con conciliación.
- Cuadrar reportes PDF/Excel de operaciones centrales; respaldos automáticos de DB + Storage y recuperación probada.
- Pruebas en Netlify, varios equipos, concurrencia, errores de red y restauración. Sin esas pruebas **NO usar cobros reales**.

## Seguridad

- El cliente solo contiene `VITE_SUPABASE_URL` y clave **publishable**, nunca una clave de servicio.
- `anon` no tiene EXECUTE sobre RPC de operaciones; `authenticated` puede llamarlas pero los comandos revisan `auth.uid()`, rol, permisos y `branch_id` en PostgreSQL.
- RLS sigue activa en las tablas públicas; las tablas privadas no permiten acceso directo del cliente.
- Las operaciones del personal poseen idempotencia por UUID y dejan actor y fecha. No compartir contraseñas.
