# Sushi Keiko V4 — MFA para dueño y publicación

Fecha: 2026-12-02. El desarrollo añade MFA TOTP para el propietario y comprueba AAL2 en la base de datos. No se guardan secretos TOTP ni códigos en el repositorio.

## Acceso de propietario

1. Iniciar sesión con el correo y contraseña de Supabase Auth.
2. Si todavía no hay segundo factor, la aplicación mostrará un QR privado para registrar en el autenticador (Google Authenticator, Microsoft Authenticator, 1Password, etc.). Escanear el QR personalmente, guardar la clave fuera del sistema y completar con el código de seis dígitos.
3. En los accesos siguientes, el sistema solicitará el código del autenticador.
4. Al autorizar anulación o consumo, el dueño deberá introducir **correo, contraseña y un nuevo código TOTP** en el modal del cajero. La verificación se hace en una sesión aislada; jamás se conserva la clave.

## Seguridad implementada

- Las políticas RLS del estado compartido (SELECT, INSERT y UPDATE) requieren JWT propietario con `aal2`.
- La edición de perfiles requiere propietario con `aal2`. El propietario AAL1 solo puede consultar su propio perfil para activar MFA.
- RPC `keiko_operate`, `keiko_employee_operate`, `keiko_operator_snapshot`, `keiko_commit_state` rechazan operaciones del propietario en AAL1, incluso al saltarse la interfaz.
- Se conservan las funciones públicas QR para clientes; personal autorizado no propietario conserva las operaciones por rol/sucursal.
- MFA TOTP usa la función de Supabase Auth disponible en Free. La protección de contraseñas filtradas es distinta y queda pendiente hasta Pro.

## Verificación

- Migración validada en transacción SQL sin persistencia: propietario AAL1 puede ver solo su propio perfil, no puede leer estado ni llamar operaciones. Propietario AAL2 sí puede leer estado y snapshot. Verificar de nuevo tras el despliegue.
- GitHub Actions debe compilar con éxito antes de fusionar. Comprobar el despliegue de Netlify asociado a `main`.

## Acciones personales necesarias

El dueño **debe** iniciar sesión y completar el QR/código en su dispositivo antes de que su cuenta quede en AAL2. Ningún agente puede completar esa parte por él. Se recomienda registrar un segundo autenticador de respaldo mediante los controles de Supabase si se pierde el teléfono; no compartir QR, clave secreta ni códigos.

## Limitaciones

El paso a Pro para respaldos y las pruebas simultáneas con distintos dispositivos se posponen por decisión del propietario. El sistema continúa sin validación E2E multiusuario y no se garantiza continuidad ante caídas de red. La primera activación de MFA del dueño todavía requiere intervención real.