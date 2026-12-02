# Sushi Keiko V4 — fase 1 de pantallas conectadas a Supabase

**El módulo interno comparte el estado central en PostgreSQL cuando se compila con `.env.production`.** Por seguridad, durante esta fase la escritura está limitada al propietario autenticado con Supabase Auth. Las cuentas `demo123` se desactivan en producción y no se guardan en la nube. El estado inicial es deliberadamente vacío: no se inventan ventas, compras, existencias ni usuarios.

**Todavía NO está listo para cobros reales o uso por personal de varias sucursales.** Falta reemplazar el puente de estado compartido por transacciones de negocio normalizadas (pedidos, pagos, stock y cierres), habilitar permisos individuales con RLS, respaldos independientes y pruebas completas. Consulta `ETAPA1_NUBE_PANTALLAS.md`.

---

# Sushi Keiko V4 — avance sobre los archivos originales de V3

> **Estado:** versión de demostración ampliada y esquema de PostgreSQL preparado.
> **Aún NO está conectada a una nube real:** la sincronización segura
> multiusuario, la base central y los respaldos automáticos requieren un proyecto
> Supabase y completar la integración del frontend mediante APIs transaccionales.
>
> Consulta primero [`AVANCE_V4.md`](AVANCE_V4.md) y
> [`CONECTAR_NUBE_V4.md`](CONECTAR_NUBE_V4.md).

Para probar: `npm install` y `npm run dev` (requiere Node.js 20.19+).
Usuario demo `dueno`, contraseña `demo123`. No usar cuentas de prueba para
operaciones reales.

---

# SUSHI KEIKO 🍣 — Sistema de restaurante (prototipo local)

Prototipo con **HTML, CSS y JavaScript**, organizado con **React y Vite** para poder trabajar fácilmente en **Visual Studio Code**. Todo está dividido en archivos por módulo y explicado en español.

**Primero lee:** [`GUIA_DEL_CODIGO.md`](GUIA_DEL_CODIGO.md), que indica exactamente dónde cambiar colores, menús, botones y reglas de negocio.

## Cómo abrirlo

1. Descomprime el ZIP.
2. Abre la carpeta `sushi-keiko-prototipo` en Visual Studio Code.
3. En la terminal ejecuta:

```bash
npm install
npm run dev
```

4. Abre la dirección que muestra Vite, normalmente `http://localhost:5173`.

Si Windows te muestra el error **Execution Policy / npm.ps1**, consulta [`INSTRUCCIONES_WINDOWS.md`](INSTRUCCIONES_WINDOWS.md), o usa `npm.cmd install` y `npm.cmd run dev`. Incluimos también `INICIAR_SUSHI_KEIKO.cmd` para iniciar desde Windows sin cambiar la configuración de seguridad.

## Cuentas demo

| Usuario | Contraseña | Acceso |
|---|---|---|
| `dueno` | `demo123` | Panel principal, menú, ventas, sucursal, caja y demás módulos |
| `cajero` | `demo123` | Ventas, caja, mesas QR y delivery |
| `sucursal` | `demo123` | Cantidades de inventario (sin costos financieros) |
| `cocina` | `demo123` | Cocina y vista de pedidos |

Las cuentas son **solo para el prototipo**: sus claves se almacenan localmente en texto claro. No las utilices en producción.

## Funciones incluidas

- Menú hamburguesa responsive con opciones filtradas por usuario.
- Punto de venta con carrito, confirmación del pago, pedidos pendientes y entrega.
- Apertura y cierre de caja con registro de métodos de pago de demostración.
- Dos mesas iniciales con sus enlaces QR, extensibles desde el panel.
- Menú digital con fotografías, precios y pedidos por mesa.
- Cocina: pedido aprobado → preparando → listo.
- Cajera-mesera: recibe aviso de «Listo» y marca «Entregado».
- Pantalla resumida con mesa, orden y «En proceso»/«Listo»; desaparece al entregarse.
- Delivery: carrito + nombre + dirección corta + método de pago; botón que prepara el mensaje de WhatsApp.
- Inventario por ingredientes y descuento automático según receta al confirmar el cobro.
- Panel del dueño y gestión de usuarios, menú y productos.

## Importante sobre el alcance

Este proyecto usa **`localStorage`**, sin servidor y sin base de datos externa. La aplicación puede funcionar localmente en una computadora, pero **no comparte pedidos entre distintos dispositivos**. No procesa pagos reales. Los QR y las fotografías de ejemplo usan recursos externos que pueden requerir conexión para mostrarse.

Se puede probar la estructura y el flujo del sistema ahora, y conectar una base de datos, autenticación segura y eventos en tiempo real en una etapa posterior.

## Verificación

La sintaxis JSX, JavaScript, las referencias internas y el CSS se pueden validar sin instalar dependencias. Para comprobar la compilación completa en tu equipo, ejecuta `npm install` y `npm run build` con conexión a Internet.

## Cambios de la versión 3 — tasa automática, recetas y marca

### Tasa de cambio BCV

- El sistema consulta automáticamente la tasa USD/VES al iniciar, al recuperar el foco de la ventana y cada 30 minutos.
- La función está en `src/servicios/tasaBCV.js`. Primero prueba `https://bcv.today/api/v1/rate.json` y, si falla, `https://ve.dolarapi.com/v1/dolares/oficial`.
- Son proveedores **externos no oficiales** que publican la cotización del BCV. No es una API directa del Banco Central.
- La pantalla **Usuarios y permisos → Configuración del negocio** muestra la tasa, fecha de vigencia, fuente, estado de sincronización y el botón de actualización manual.
- La tasa se usa automáticamente en pagos en bolívares y en pagos mixtos de `Ventas.jsx`.
- Cuando falla internet, se conserva la última cotización **verificada**, con aviso. Si no hay una tasa verificada, no se permite confirmar pagos en bolívares: no se inventa una tasa.
- Se registra la tasa utilizada para cada pedido (`rateSnapshot`), con el fin de conservar la referencia histórica.
- El prototipo no tiene servidor propio, pero **sí necesita internet para consultar la cotización, cargar imágenes externas y abrir WhatsApp**.

### Recetas enlazadas al menú

1. Accede como `dueno` y ve a **Menú**.
2. Crea o edita un producto, con nombre, precio, foto y descripción.
3. Pulsa **Guardar y editar receta**. El sistema abre la ficha del producto en **Recetas**.
4. Indica las cantidades que consume cada plato y los costos unitarios de los ingredientes.
5. Visualiza el costo estimado y el margen bruto aproximado del plato, y pulsa **Guardar receta**.
6. Al confirmar la venta, el sistema descuenta el inventario de acuerdo con la receta y conserva un costo de ingredientes aproximado en la orden.

**Importante:** los costos que aparecen en los datos iniciales son ficticios. Debes reemplazarlos por los reales. El costo de un ingrediente es global y afecta las estimaciones de todos los productos que lo usan. No se incluyen gastos operativos, mano de obra ni impuestos en el margen de receta.

### Logo y mesas

El logo local está en `src/assets/keiko-logo.png` y `public/logo-keiko.png` (icono de pestaña). Aparece en el login, encabezado privado, menú QR, delivery y pantalla de seguimiento. Eliminamos la opción de **renombrar mesa**; las mesas se numeran automáticamente al agregarlas.

### Validaciones realizadas

Se verificó la sintaxis de JavaScript/JSX con el parser de TypeScript, las importaciones relativas, la sintaxis CSS y el mecanismo de respaldo de la tasa BCV con respuestas simuladas. **No se comprobó una compilación completa ni una consulta desde un navegador real**, porque este entorno no tiene instaladas las dependencias del proyecto ni acceso directo a internet desde la terminal.

## Conexión operativa — Etapa 2 (desarrollo)

Se agregaron servicios seguros para caja, ventas, cocina, inventario, delivery y algunos procesos de personal. Consulta [`OPERACIONES_NUBE_FASE2.md`](OPERACIONES_NUBE_FASE2.md) para el detalle, verificaciones y pendientes. **No es una liberación para cobros reales**: falta validación con usuarios de cada rol y sincronización multi-dispositivo.
