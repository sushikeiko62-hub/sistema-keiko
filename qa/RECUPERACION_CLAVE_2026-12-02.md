# Sushi Keiko — recuperación y cambio de contraseña

**Fecha:** 2026-12-02.

## Hallazgo en registros de Supabase

Alrededor de 08:38–08:41 UTC, auth_logs mostró el envío del correo recovery, y después errores de enlace inválido o expirado. También apareció referer: http://localhost:3000. No se puede excluir un escáner de correo que haya consumido el token.

## Cambios de aplicación

- /recuperar-clave: resetPasswordForEmail con redirectTo = origen actual + /restablecer-clave.
- /restablecer-clave: verifica que exista sesión, permite actualizar contraseña y cierra sesión al terminar.
- /mi-cuenta: comprueba la contraseña anterior mediante cliente Supabase aislado y actualiza la contraseña propia.
- Botón ojo de mostrar/ocultar en inicio de sesión, autorización, alta local, recuperación y Mi cuenta.
- No guarda contraseñas en estado compartido ni localStorage.
- Clave nueva: al menos 12 caracteres, mayúsculas, minúsculas y números.
- Pruebas automáticas de validación añadidas a GitHub Actions.

## Configuración necesaria en panel Supabase

En Authentication → URL Configuration del proyecto apekmmorbzuljdhyqzhw:

1. Site URL: https://sistema-keiko.netlify.app
2. Redirect URLs: agregar https://sistema-keiko.netlify.app/restablecer-clave

Panel: https://supabase.com/dashboard/project/apekmmorbzuljdhyqzhw/auth/url-configuration

Sin permitir esa ruta, Supabase puede redirigir al Site URL incorrecto o rechazar el enlace. Es un cambio manual, no un permiso de base de datos.

## Prueba manual

1. Entrar al sitio → ¿Olvidaste tu contraseña? → introducir correo registrado.
2. Revisar la entrega del correo (y spam).
3. Abrir una sola vez el enlace más reciente, comprobar /restablecer-clave y cambiar contraseña.
4. Entrar con clave nueva y revisar que los permisos sigan intactos.
5. Con sesión iniciada, probar Mi cuenta → Cambiar contraseña.

Si Supabase continúa sin entregar correos, revisar Authentication → SMTP Settings y los límites del proveedor. El SMTP predeterminado tiene límites para producción.

No se enviaron correos de prueba ni se cambió una contraseña real desde el asistente.
