# Sushi Keiko V4 · Auditoría y endurecimiento de seguridad

Fecha: 2026-12-02. Entorno: Supabase `apekmmorbzuljdhyqzhw`, rama `feature/nube-pantallas-fase1`.

## Hallazgos corregidos

1. **ACL peligrosamente permisivas.** Antes, `anon` y `authenticated` heredaban `TRUNCATE`, `TRIGGER`, `REFERENCES` y demás permisos directos sobre tablas públicas. RLS **no protege** operaciones `TRUNCATE`. Se revocaron permisos masivos y se concedió lo mínimo: `keiko_public_board` lectura pública; `profiles` lectura/alta/modificación autenticada con RLS; `keiko_app_state` lectura/modificación autenticada para propietario con RLS. El resto de tablas públicas quedó sin permisos directos para estos dos roles.
2. **Cuatro RPC antiguas de contabilidad duplicada.** Se revocó `EXECUTE` a `anon`, `authenticated` y `PUBLIC` sobre `adjust_inventory`, `create_counter_order`, `open_cash_shift`, `pay_order`. El POS V4 utiliza `keiko_operate`, `keiko_employee_operate` y `keiko_operator_snapshot`, con validación de roles, sucursal y operaciones.
3. **Privilegios heredados al crear objetos.** Se desactivaron los GRANT predeterminados que la cuenta `postgres` otorgaba a `anon`/`authenticated` sobre tablas, funciones y secuencias nuevas. Los futuros objetos requerirán GRANT explícito. *Nota:* `supabase_admin` también posee sus propios permisos predeterminados; no pudieron cambiarse desde el rol `postgres`, que no es miembro de `supabase_admin`. Revisar cualquier futuro objeto creado por ese rol.
4. **Autorización especial de dueño.** Anulación de pedidos y consumos de empleados sólo son ejecutables por un JWT del dueño (`owner`) en el servidor. El formulario obtiene la contraseña del dueño mediante inicio de sesión en un cliente Auth aislado (`persistSession:false`). No convierte la sesión de cajera en sesión de dueño.
5. **Credenciales de prueba.** Se eliminaron del `SEED` los usuarios/contraseñas predefinidos y el texto de acceso demostración de la pantalla de login.

## Pruebas posteriores

- `anon` no tiene `TRUNCATE` sobre `profiles`, ni `SELECT` sobre `keiko_app_state`; sí puede `SELECT` del tablero QR sanitizado.
- `authenticated` no tiene `TRUNCATE` sobre `keiko_app_state`, ni escritura directa sobre `payments`; el propietario conserva `SELECT/UPDATE` bajo RLS y `keiko_operator_snapshot()` es funcional.
- Las cuatro RPC heredadas ya no son ejecutables por usuarios autenticados; las nuevas RPC operativas y las cuatro RPC QR públicas siguen teniendo permiso de uso por sus roles previstos.
- Simulación con `SET LOCAL ROLE authenticated` y JWT de una cuenta temporalmente cambiada a `manager`: cancelación y consumo sensible rechazados (2/2). Misma cuenta como dueño: ambas operaciones completadas. Todas las simulaciones en `BEGIN ... ROLLBACK`.
- 15/15 tablas del esquema `public` continúan con RLS habilitado.
- Estado final tras pruebas: `revision=0`, pedidos=0, turnos=0, empleados=0, recibos de operaciones=0.

## Advertencias restantes / no declaramos producción lista

- Supabase Auth aún informa `auth_leaked_password_protection` desactivada. No hay herramienta conectada para cambiarla; configurar en **Supabase → Authentication → Providers → Email / Password security** cuando esté disponible. Consulte https://supabase.com/docs/guides/auth/password-security .
- Lints de funciones `SECURITY DEFINER` siguen apareciendo: 4 RPC públicas de QR son deliberadamente públicas por token UUID; otras RPC operativas son invocables por `authenticated` y realizan comprobación de rol y permiso dentro de su código. Revisar periódicamente la lógica; un lint no equivale automáticamente a una vulnerabilidad, pero implica mayor superficie de riesgo.
- Revisar sesiones reales, MFA/reautenticación de dueño, cierre de sesión en todos los dispositivos, pruebas adversariales y rotación de claves. La nueva exigencia de contraseña del dueño está validada en UI y por rol en el servidor; un dueño que ya posee JWT válido puede llamar directamente a operaciones de su rol, como en la arquitectura actual.
- **Respaldos automáticos Pro y pruebas de dispositivos** se dejan para las fases indicadas por el propietario; este aplazamiento conserva riesgo operativo. No fusionar a `main` hasta aprobación.
