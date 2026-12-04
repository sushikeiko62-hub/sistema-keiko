# V5 — Contrato de integración y pruebas de aceptación (NO DESPLEGAR)

Estado: reglas de dominio en src/lib/reglasV5.js y pruebas unitarias; no son aún operaciones de producción.

## Integración obligatoria
- Supabase: operaciones transaccionales con bloqueo/validación de estado, idempotencia, usuario activo, sucursal y auditoría. No confiar en actor, monto de venta, efectivo pendiente ni permisos enviados por el navegador.
- Descuentos 0–100%: cálculo servidor; autorización especial con identidad comprobada en sesión separada y alcance de pedido/monto. 100% permite aprobar sin pago y descontar receta una sola vez.
- Delivery: vincular empleado repartidor con perfil Auth mediante identificador único. Snapshot del repartidor solo devuelve sus pedidos; no incluir datos financieros de otros empleados. Asignación/reasignación por pedido incluso en viajes múltiples. Eliminar acceso previo al reasignar.
- Confirmación de dólares físicos: empleado de ventas con caja abierta propia registra recepción, sin segunda autorización. Mantener cuentas por cobrar del repartidor hasta entrega; no contabilizar efectivo antes de recibirlo ni duplicar venta al recibirlo. Parciales permitidos. Liquidar cada carrera una vez, solo si entregada y saldo en efectivo cero. No permitir reasignar entregados.
- Gastos: proveedores, compras, otros; datos de factura y sucursal, moneda, comprobante privado, pagado/parcial/pendiente. Abonos con auditoría y movimientos de caja correspondientes; inventario vinculado sin duplicar costo. Deuda sin pago no reduce caja.
- Adelantos: vales por empleado, moneda, método, saldo, motivo, autorización y salida de caja; deducción parcial o total en nómina sin doble egreso.
- Zinli: método USD no efectivo, independiente de Zelle. Añadir a validación de servidor, ventas, menú público, pagos mixtos, reportes, egresos y conciliación. No confundir registro manual con integración directa a una API de Zinli.
- Pruebas en dos usuarios/dispositivos, cierre de caja, concurrencia, repetición de solicitudes, permisos, sucursales, persistencia y restauración; datos ficticios en entorno aislado.

## Respaldo diario
Horario solicitado en la configuración de ejemplo: 00:00 Venezuela (04:00 UTC), conservación 30 días. Destinatario se configura como secreto/verificado en entorno privado; no guardar el correo ni contraseñas en repositorio público.
Diseño: tarea del servidor; exportación consistente de PostgreSQL (esquema/datos y objetos necesarios de Auth conforme al procedimiento de restauración de Supabase), copia independiente de Storage, manifiesto con checksum y cifrado autenticado. Guardar en destino privado separado del proyecto. Email mediante servicio configurado con enlace privado de caducidad o archivo cifrado dentro del límite del proveedor; clave de recuperación por canal independiente. Enviar aviso de fallo y reintentar. Nunca enviar contraseñas o claves sin cifrar. No borrar copias previas hasta validar nueva copia y verificar restauración. Probar recuperación en instancia aislada. Sin credenciales ni destino de respaldo no puede activarse ni validarse el envío real.

## Estado
No ejecutar migraciones contra producción ni fusionar main. Pruebas unitarias de dominio no equivalen a prueba integral de servidor ni de interfaz. El workflow V5 existente ejecuta npm test y npm run build, sin pasos de publicación. Se debe comprobar explícitamente su conclusión y los fallos de integración antes de aprobar.

## Remuneración por empleado y tarifas de delivery (requisito 04-12)
- El dueño elige modalidad de pago independiente del rol de acceso: salario por periodo (importe y número de días, elegidos por el dueño) o remuneración variable por entrega. Los repartidores de Keiko cobran por carrera, no un salario fijo en esta modalidad.
- Para salario se guarda la configuración por empleado y una copia de la configuración al liquidar. No usar un periodo de días distinto sin cambio autorizado. Las faltas no remuneradas se descuentan según ese periodo.
- En asignación de cada pedido, incluso dentro de un viaje múltiple, registrar tarifa del repartidor, moneda y tipo de ruta. El importe lo indica la persona autorizada según distancia; no hay tabla de km ni tarifas fijas aprobadas aún.
- Ruta normal: recargo al cliente cero. Ruta larga/fuera de zona: posibilidad de recargo, con motivo y confirmación del cliente antes del cobro de la venta. No modificar silenciosamente una orden pagada al asignarla. Recargo al cliente y costo del repartidor son importes distintos; no descontar uno del otro al calcular remuneración.
- En pantalla del repartidor mostrar tarifa acordada por pedido y estado de liquidación; contabilizar separadamente carreras habilitadas, bloqueadas por divisas pendientes y pagadas, por moneda. Reasignación conserva historial, no duplica comisión, y exige nueva confirmación si cambia la tarifa.
- Los cálculos de dominio y 7 casos de prueba se encuentran en reglasV5.js y reglasV5.test.js. Pendiente conexión con perfiles Auth, persistencia de configuración y tarifas, ventas antes del pago, pantalla de asignación y liquidación transaccional. No aplicar los cambios a producción hasta que se validen con dos sesiones y pedidos ficticios.

## Aclaración de nómina y acceso técnico
- Salarios ordinarios: semanales (7 días de calendario), en VES exclusivamente. Días laborables programados configurables entre 1 y 7; solo descontar faltas no remuneradas sobre la programación confirmada. No asumir que las carreras de delivery son salarios.
- Panel técnico: ruta /tecnico, sesión Supabase activa y permiso explícito de perfil administrador, no incluido por defecto. El propietario concede el permiso al crear/editar la cuenta. No incorporar credenciales o identificadores personales al código.
- El panel incluye enlaces al código y CI y diagnóstico básico. No expone secretos ni modifica el servidor. Permisos especiales operativos autónomos deben ser explícitamente delegados, comprobados en cada RPC y auditados con identidad técnica; no implementar un bypass global del dueño, RLS o MFA.
- Pendiente provisionar la identidad técnica por canal seguro, probar autorización en staging y configurar permisos especiales del servidor. El repositorio es público en el momento de esta revisión; cambiar su visibilidad requiere una decisión independiente.
