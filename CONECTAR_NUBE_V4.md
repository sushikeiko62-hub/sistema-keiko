# Sushi Keiko V4 — base de datos y nube

## Estado honesto de esta entrega

El proyecto **continúa como demostración local**. La migración SQL en
`supabase/migrations/202611240001_sushi_keiko_v4.sql` es la **base para montar
PostgreSQL multi-sucursal**, pero **no hay todavía sincronización real** con la
nube ni autenticación de producción: los botones y datos de esta demo siguen
utilizando el navegador. No utilizar para operaciones comerciales reales.

## Arquitectura acordada

1. **Web React/Vite** basada en la V3, con fotos y pantallas separadas.
2. **Supabase Auth** para cuentas reales con contraseñas manejadas por el
   proveedor. Nunca guardar contraseñas en tablas de negocio ni localStorage.
3. **PostgreSQL** central, con sucursales, usuarios, permisos por pantalla,
   inventarios independientes, ventas, pagos, caja, nómina, delivery y auditoría.
4. **Transacciones SQL/funciones RPC o API segura** para cobrar, descontar
   recetas, cerrar caja, autorizar acciones y liquidar consumos, de modo que
   todo se confirme o falle como una única operación y sin duplicar cobros.
5. **Realtime autorizado por sucursal** para mostrar comandas en cocina y caja,
   evitando que usuarios de otra sede lean pedidos privados.
6. **Storage privado** para capturas de pago, fotos y otros archivos.
7. **Copias externas e independientes**: respaldos programados de PostgreSQL
   y copias adicionales de los archivos de Storage, conservación de versiones
   y pruebas de restauración. Excel/PDF no sustituyen las copias.
8. **Contingencia**: cola local con identificadores idempotentes; permitir
   efectivo y pedidos offline solo tras validar las reglas de conciliación,
   sincronizando al volver la conexión. Comunicación caja-cocina sin internet
   exige un servidor o puente en red local; Wi-Fi por sí solo no basta.

## Pasos pendientes para conectar la nube

1. Crear proyecto Supabase y elegir región adecuada; obtener URL pública y
   clave *publishable* (no compartir la service role).
2. Revisar, probar en un proyecto de staging y aplicar la migración SQL.
3. Crear los usuarios con Auth, vincularlos a `profiles` y `branch_members`,
   y definir permisos individuales en `page_permissions`.
4. Reemplazar `src/store.jsx` (localStorage) por servicios API con sesión
   real; migrar cada pantalla a lecturas y mutaciones transaccionales.
5. Implementar RPC de ventas, inventario, nómina y autorizaciones con segunda
   verificación de credenciales de dueño o administrador en un backend.
6. Agregar reconciliación offline y pruebas de concurrencia entre tabletas;
   probar backups de base y objetos, y recuperación ante pérdida de internet.
7. Configurar variables de entorno en Netlify para el cliente (solo claves
   publicables), y secretos únicamente en el backend seguro.

## Reglas de seguridad

La migración activa RLS y revoca escrituras directas en tablas críticas. No
liberar escrituras hasta contar con transacciones seguras y pruebas de
permisos. El botón de autorización de la demo valida contraseñas locales **solo
para probar el flujo visual**, no es seguridad de producción.

## Código de la V3

Se conserva la estructura modular y el diseño original. V4 separa Usuarios y
Configuraciones, añade control por pantallas, nuevos módulos y respaldos
locales, pero **no pretende que esos módulos ya constituyan la operación
conectada por internet acordada**.
