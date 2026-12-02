# MFA del propietario — aplazado por decisión del cliente

**Decisión:** El cliente evaluará MFA posteriormente. No es requisito para ingresar ahora.

## Estado de la versión
- Se conserva el acceso por correo y contraseña de Supabase Auth; no se exige vincular un autenticador ni introducir TOTP.
- Se revierten exclusivamente las condiciones AAL2 en RLS y las cuatro RPC internas. No se eliminan roles, RLS, validaciones de dinero, inventario ni la obligación de reconfirmar la contraseña del dueño para anulaciones y consumos.
- La interfaz vuelve al flujo probado de aprobación por credenciales de dueño, sin campo obligatorio de MFA.
- El código de MFA está conservado en archivos sin uso para evaluar su activación en otra versión, mediante decisión explícita del cliente.
- Los respaldos avanzados y la protección de contraseñas filtradas se revisarán en Supabase Pro, según decisión del usuario.

## Control de calidad
- Se ejecutó SQL reversible sobre los cambios antes de migrar: cuenta dueña con AAL1 pudo leer datos y snapshot; el rol anónimo siguió sin permisos para operar.
- La migración `20261202084500_defer_owner_mfa.sql` se aplicará a Supabase y el proyecto se compilará en GitHub Actions.
- La activación MFA futura requerirá configuración guiada por el cliente, pruebas end-to-end y cambio de política explícito.

**Nota de seguridad:** Posponer MFA implica menor protección frente a robo de contraseñas. Mantener contraseñas únicas y seguras y restringir cuentas propietarias.
