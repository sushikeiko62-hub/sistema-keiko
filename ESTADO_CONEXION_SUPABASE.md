# Sushi Keiko — estado técnico real (1 de diciembre de 2026)

## Conectado y verificado
- Supabase proyecto `apekmmorbzuljdhyqzhw`. Usuario de Auth propietario existente, correo confirmado, perfil `owner` activo. **No se han hecho pruebas con su contraseña real**.
- `src/servicios/supabase.js` es el único cliente Supabase; `src/lib/supabase.js` reexporta el mismo cliente.
- `.env.production` contiene exclusivamente la URL y clave **publicable** (no claves secretas). La rama principal todavía no se ha actualizado ni publicado en Netlify.
- Estado privado `keiko_app_state` con RLS solo para propietario y control optimista de `revision`. El proveedor React no usa `localStorage` para los registros del negocio; no se precargan inventarios, ventas ni usuarios ficticios.
- La pantalla pública y delivery leen `keiko_public_board`, proyección sanitizada por trigger. La vista de estados solo muestra orden, mesa y estado; nunca recetas, datos personales o tokens de edición.
- QR por mesa con `qrToken` aleatorio, generación local y rotación. RPC anónimas `keiko_public_lookup_table`, `keiko_public_submit_order` y `keiko_public_modify_order` crean/editan/cancelan pedidos pendientes en la BD con validación de precio del servidor, límites y token privado de edición. Se verificó la lógica con pruebas SQL en transacción revertida.
- Las RPC relacionales de inventario, pedido de mostrador, apertura de caja y cobro exigen permisos por módulo además del rol (ver función privada `keiko_private.has_permission`).
- Tarea programada `keiko-daily-state-snapshot`, 07:00 UTC / 03:00 Venezuela, 60 días; instantáneas **internas** de la misma BD, no respaldos de desastre externos.
- GitHub Actions: compilación Vite, chequeo contra contraseñas demo y pruebas Chromium de login/páginas públicas a 390px y 1440px. Existe además prueba SPA con Auth simulado para los módulos privados, que debe terminar de pasar antes de publicar.

## Bloqueos reales para producción
- Ventas, caja e inventario de la interfaz del dueño siguen usando un estado JSON compartido con guardado CAS. **No están conectados de extremo a extremo a las tablas SQL relacionales ni todas las operaciones son transacciones atómicas**. No procesar cobros reales aún.
- Creación de usuarios vía Auth/Edge Function y permisos en `profiles` disponibles. **El acceso operativo de empleados queda bloqueado de forma deliberada** mientras no exista escritura transaccional y lectura por permisos para ellos: no deben trabajar con datos ficticios ni tener acceso al estado financiero completo.
- Pendiente unificar por sucursal inventarios, precios, nómina, empleados, consumos, reportes, pagos mixtos, moneda, turnos, cocina y delivery con datos relacionales.
- Pruebas de integración reales: autenticar dueño en despliegue seguro, abrir/cerrar caja, cobros mixtos sin doble registro, stock atómico, manejo de errores/concurrencia, permisos de empleados, QR desde otro dispositivo.
- Habilitar protección contra contraseñas filtradas en Supabase Auth desde el panel, completar backups externos y plan de restauración.
- **NO se ha publicado en Netlify ni se ha fusionado esta rama con `main`**. Solo desplegar después de cerrar los puntos críticos.

## Pruebas
GitHub Actions `.github/workflows/verify.yml`, pruebas `scripts/smoke.mjs` y `scripts/smoke-auth.mjs`; las credenciales de las pruebas son completamente simuladas.
