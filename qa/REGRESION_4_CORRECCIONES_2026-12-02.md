# Sushi Keiko V4 — regresión de cuatro incidencias

**Fecha:** 2026-12-02  
**Ámbito:** cuatro errores abiertos en [GitHub #2](https://github.com/sushikeiko62-hub/sistema-keiko/issues/2).  
**Supabase:** proyecto `apekmmorbzuljdhyqzhw`, migración `keiko_qa_fix_four_controls_20261202`, versión `20261202075400`.  
**Resultado:** **26 de 26 verificaciones técnicas aprobadas** en SQL. Las transacciones de prueba se revirtieron (`BEGIN ... ROLLBACK`).

## Correcciones aplicadas

| Error previo | Nueva protección en la función `keiko_operate` |
|---|---|
| Caja acepta un conteo incorrecto | El servidor calcula el efectivo esperado separadamente en USD/Bs, sumando fondo inicial, efectivo neto de vuelto y movimientos manuales del turno. Rechaza diferencias antes de cerrar y guarda valores esperados y diferencias en el cierre correcto. |
| Viaje entregado, pedido permanece listo | Al confirmar la entrega, se validan todos los pedidos del viaje y se cambia tanto el viaje como cada pedido a `delivered` con fecha y responsable, en una sola transacción. Se bloquea marcar desde Ventas un pedido asignado a viaje. |
| Pago móvil sin referencia | Es obligatorio introducir **exactamente cuatro dígitos** de la referencia en el servidor; la interfaz añade el campo y transmite el valor. No se afirma que esto verifique la recepción bancaria. |
| Carrera extra con repartidor inexistente | Solo se acepta un empleado registrado, activo y perteneciente a la sucursal del movimiento. El permiso de registrar tarifas extraordinarias continúa reservado al dueño. |

## Resultados de prueba

### Flujo integrado (19/19)

1. Apertura de caja válida.
2. Crear pedido delivery.
3. Rechazo de pago móvil sin referencia.
4. Rechazo de referencia de tres dígitos.
5. Pago móvil válido con cuatro dígitos.
6. Cobro mixto (USD + Bs) con vuelto y efectivo neto.
7. Descuento de inventario por receta.
8. Rechazo de cierre de caja con diferencia.
9. Verificación de que el rechazo no cierra el turno.
10. Asignación de viaje delivery.
11. Bloqueo de entrega desde Ventas con pedido asignado a viaje.
12. Confirmación de entrega que cambia viaje y pedido juntos.
13. Rechazo de segunda entrega.
14. Rechazo de carrera con ID de repartidor inexistente.
15. Rechazo de carrera con empleado inactivo.
16. Rechazo de carrera con repartidor de otra sucursal.
17. Carrera válida para repartidor activo y de la misma sucursal.
18. Cierre conciliado con efectivo neto correcto.
19. Rechazo de segundo cobro del mismo pedido.

### Casos adicionales (7/7)

20. Cierre en Bs incorrecto rechazado con movimientos de caja reales.
21. Cierre correcto en ambas monedas después de entradas y salidas.
22. Cajas separadas por sucursal, sin mezclar saldos.
23. Rechazo de doble cierre con UUID nuevo.
24. Atomicidad de viaje con dos pedidos cuando uno ya no está listo: no cambia ninguno.
25. Cajera no puede registrar carrera extraordinaria reservada al dueño.
26. Cocina no puede cerrar caja.

## Verificación de integridad

- Dinero de prueba: venta USD 30, efectivo USD 20 + Pago móvil Bs 1.500 con tasa de prueba Bs 100/USD. Vuelto USD 5, efectivo neto USD 15. Cierre con USD 0 fue rechazado; USD 15 fue aceptado.
- Otra prueba: fondo inicial Bs 100/USD 10, venta en efectivo Bs 500/USD 20, movimiento salida USD 3 y entrada Bs 50. Saldo esperado y aceptado: **Bs 650 / USD 27**.
- El escenario de entrega con dos órdenes demuestra que, si una no está lista, falla todo el viaje.
- Las pruebas usan el rol `authenticated` y un `auth.uid()` simulado bajo transacción SQL. **No sustituyen** sesiones reales de empleados ni concurrencia desde dos dispositivos.

## Pendiente antes de operación comercial

- E2E con cuentas reales de cada rol y dos dispositivos, incluyendo reconexión, auditoría y conciliación de faltantes autorizada.
- Verificación humana del pago móvil/comprobante; la referencia de cuatro cifras **no confirma** la liquidación.
- Reportes versus cobros reales, respaldos con restauración y contingencia.
- La PR de integración continúa separada de `main` hasta aprobación del despliegue. Esta reparación en Supabase ya está aplicada, pero **no equivale a certificar todo el POS para producción**.