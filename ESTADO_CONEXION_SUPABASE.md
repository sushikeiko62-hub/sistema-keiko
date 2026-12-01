# Estado de conexión Keiko — 2026-12-01

## Confirmado
- Supabase PostgreSQL activo; se aplicó migración remota `initial_keiko_pos_schema`.
- Tablas: profiles, categories, products, ingredients, recipes, tables, cash_shifts, exchange_rates, orders, order_items, payments, inventory_movements.
- RLS habilitado en las 12 tablas. Dos mesas de ejemplo creadas.
- Se agregó `src/lib/supabase.js` como cliente central para React y `.env.example` con valores publicables.

## Importante
La aplicación V4 existente utiliza `src/store.jsx` y datos locales. **No se ha sustituido ese flujo**, ni está conectado el proceso de ventas y caja a la nube. La migración remota inicial es más sencilla que la migración V4 multi-sucursal que ya existe en el repositorio; no aplicar esa segunda migración sin revisar conflictos y compatibilidad. Las cuentas de demostración NO son cuentas de Supabase Auth.

## Pendiente para producción
Reconciliar el modelo V4 con el esquema remoto, autenticar perfiles reales, implementar RPC de cobro/stock/cierre de caja, conectar pantallas React, configurar hosting y probar operaciones y permisos. No utilizar la demo para transacciones reales.
