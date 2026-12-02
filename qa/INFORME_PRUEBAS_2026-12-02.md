# Informe de pruebas — Sushi Keiko V4

**Fecha:** 2026-12-02  
**Versión evaluada:** `feature/nube-pantallas-fase1`, commit `ccf6710ce68efe5d221d6301f2eb50e7493f3e93` (PR #1).  
**Ambiente:** proyecto Supabase conectado, en pruebas de SQL con `BEGIN ... ROLLBACK`.  
**Resultado global:** **41 verificaciones correctas, 4 fallidas, 45 en total. NO APTO para ventas reales.**

## Matriz de resultados

| Grupo | Aprobadas | Fallidas | Alcance |
|---|---:|---:|---|
| Flujo operativo | 11 | 2 | Abrir caja, idempotencia, crear pedido, cobro mixto, cálculo de vuelto, descuento receta, merma, cocina, asignación de delivery, cierre |
| Roles y permisos | 13 | 0 | Cocina, cajera, administrador, delivery; acciones admitidas/rechazadas y separación de sucursales (fixtures corregidas en la repetición) |
| Privacidad de inventario por sucursal | 3 | 0 | No muestra pedidos ajenos ni datos del cliente al perfil exclusivo de inventario |
| Personal y nómina | 6 | 0 | Asistencia, consumo, descuento en Bs, idempotencia, prevención de doble liquidación y no redescuento |
| QR público/anónimo | 8 | 0 | Mesa válida, crear pedido, reintento, modificar, cancelar, bloqueo tras cancelación, token inválido y prohibición de abrir caja anónimamente |
| Validaciones especiales | 0 | 2 | Pago móvil sin referencia y carrera extra para repartidor inexistente |
| **Total** | **41** | **4** | **Pruebas técnicas, no pruebas en dispositivos reales** |

## Defectos confirmados que bloquean producción

1. **[Alta] Cuadre obligatorio de caja:** después de cobrar efectivo neto, `close_shift` aceptó cierre con USD 0/Bs 0 sin exigir justificación, aprobación ni conciliación correcta. Debe calcular el saldo esperado en el servidor, registrar diferencia y exigir autorización correspondiente.
2. **[Alta] Entrega de delivery no termina el pedido:** `trip_delivered` cambió el viaje a `delivered` pero el pedido siguió `ready`. La actualización debe ser atómica, y no permitir dobles entregas.
3. **[Alta] Pago móvil sin identificación de referencia:** `pay_order` aceptó `Pago móvil` con `reference: ""`. Debe requerir los cuatro últimos dígitos de referencia y validar captura cuando se adjunte, sin inventar comprobantes.
4. **[Media/Alta] Carrera extraordinaria con repartidor inexistente:** `extra_trip` aceptó un `driverId` que no existe entre los empleados activos de la sucursal. Validar existencia, actividad, sucursal y registro contable.

Los cuatro defectos se reprodujeron en SQL con datos de prueba. **No se han corregido en esta ronda**; este documento registra la evidencia para su resolución y prueba de regresión.

## Verificaciones de integridad

- Cobro de 3 productos a USD 10 con USD 20 efectivo + Bs 1.500 (tasa ficticia QA: Bs 100/USD): total USD 30, vuelto USD 5, consumo de aguacate de 300 g (saldo inicial 1.000 g → 700 g), merma de 50 g (saldo → 650 g).
- Reintentos con el mismo UUID no duplicaron apertura ni consumo de empleado; un segundo cobro del mismo pedido fue rechazado.
- Nómina simulada: salario Bs 1.000, consumo USD 5 con tasa QA Bs 100/USD, descuento Bs 500 y neto Bs 500. No se repitió el descuento al liquidar un segundo periodo.
- Validación de roles usando `SET LOCAL ROLE authenticated` / `anon` y JWT simulado **dentro de transacciones revertidas**. No representa una sesión E2E real de cada empleado.
- Estado central confirmado después de pruebas: revisión 0, 0 pedidos, 0 cajas, 0 empleados y 0 recibos transaccionales.
- GitHub Actions `Validar Sushi Keiko`: `success`; vista previa Netlify: estado de despliegue `success`. Esto **no equivale** a haber navegado por las pantallas en un navegador real.

## Pruebas que todavía faltan

- Iniciar sesión con cuentas Supabase Auth reales de cada rol y observar permisos desde un móvil y una computadora distintos.
- Ejecutar concurrencia real desde dos dispositivos (caja/cocina/delivery) y verificar Realtime, reconexión y colisiones.
- Confirmar referencias/capturas de pago móvil, validación bancaria manual, vuelto en varias monedas, cierre conciliado y aprobación de diferencias.
- Reportes PDF/Excel confrontados con ventas, compras, mermas y nómina; prueba de respaldo/recuperación de base de datos y Storage.
- Delivery público más allá del envío a WhatsApp, y pruebas de caída/retorno de internet.
- Revisión de avisos de seguridad de Supabase relativos a funciones `SECURITY DEFINER` y protección contra contraseñas filtradas.

**Decisión QA:** Mantener PR #1 sin fusionar a `main` y no procesar operaciones comerciales hasta corregir las incidencias y completar E2E.
