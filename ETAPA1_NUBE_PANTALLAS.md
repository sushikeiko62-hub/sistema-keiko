# Paso 1 — Conexión de las pantallas con Supabase

## Entregado
- Configuración de Supabase con **clave publicable** y URL. Nunca service_role en frontend.
- Autenticación real del **dueño** con correo y contraseña de Supabase Auth. Demo local solo en Vite DEV.
- `AppProvider` es punto único de datos de todas las pantallas internas. Carga PostgreSQL, persiste en la nube por RPC y refresca cambios de otros dispositivos cada 3,5 s.
- Actualización con comparación atómica de `revision` para evitar que una escritura antigua reemplace pedidos de otro dispositivo sin aviso.
- Las cuentas y contraseñas **no** se incluyen en el estado compartido. Solo se leen perfiles reales de `public.profiles`.
- QR: nuevas mesas reciben token aleatorio. Pedidos, modificaciones y estados públicos usan RPC con tokens; la vista previa solo lee el tablero público filtrado.
- Mensajes de errores visibles si la nube rechaza un cambio.
- Se impide que la importación o reinicio local borren información central.

## Restricciones de seguridad
- **Etapa 1 = solo dueño.** El resto de los roles NO puede acceder al estado privado mientras no se implemente control por sección/tablas y operaciones autorizadas por RLS/RPC.
- Usuario/cajero/cocina/delivery quedan en espera de esta integración por rol; NO se habilitan con credenciales demo en producción.
- El archivo `.env.production` solo contiene credenciales **publicables**; no contiene claves secretas.
- Los datos de prueba (stock/precios ficticios, usuarios `demo123`) NO se cargaron en Supabase. Se parte de un estado real vacío.
- Este paso conecta navegación y estado, pero **no constituye un POS seguro terminado**. Cobros, nómina, inventario y anulaciones requieren RPC específicas que validen autoridad, integridad, idempotencia y auditoría en servidor.
- Realtime se implementa con consulta periódica como primera etapa; se migrará a suscripciones autorizadas por sucursal.
- El respaldo JSON no sustituye un respaldo externo y restauración probada.

## Verificaciones manuales necesarias
1. Acceder con correo y contraseña reales del propietario, confirmar que no aparezca `demo123`.
2. Abrir la aplicación en dos dispositivos del dueño y comprobar que al crear un producto vacío no se duplica un cambio concurrente.
3. Crear una mesa y verificar que su QR tenga token aleatorio, no `mesa-1`.
4. Publicar un producto real, pedir vía QR y verificar estado pendiente en caja.
5. Probar sin red: guardar debe mostrar error, no confirmar una operación.
6. Revisar la integridad de pagos, inventarios, roles y respaldos ANTES de aceptar ventas reales.