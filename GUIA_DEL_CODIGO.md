# Guía de código — SUSHI KEIKO

Esta guía te indica **en qué archivo se cambia cada elemento**. El prototipo utiliza HTML, CSS, JavaScript, React y Vite, y se ejecuta localmente.

## Organización de carpetas

```text
sushi-keiko-prototipo/
├── index.html                       # Documento HTML principal
├── package.json                     # Dependencias y comandos npm
├── INICIAR_SUSHI_KEIKO.cmd          # Inicio cómodo en Windows (sin cambiar la policy)
├── INSTRUCCIONES_WINDOWS.md         # Solución del error de PowerShell
├── src/
│   ├── main.jsx                     # Monta la aplicación React en el HTML
│   ├── App.jsx                      # Las rutas principales de las páginas
│   ├── store.jsx                    # Lógica y guardado local de los datos
│   ├── seed.js                      # Datos de prueba: menú, mesas y cuentas
│   ├── roles.js                     # Nombres de los roles de empleados
│   ├── styles.css                   # Diseño visual, colores y botones
│   ├── componentes/
│   │   ├── Navegacion.jsx           # Menú hamburguesa, login y cabecera
│   │   └── Comunes.jsx              # Tarjetas, productos, etiquetas y carrito
│   └── paginas/
│       ├── PanelPrincipal.jsx       # Resumen privado del dueño
│       ├── Ventas.jsx               # Cajera-mesera, cobros y entregas
│       ├── Caja.jsx                 # Abrir, movimientos y cerrar caja
│       ├── Cocina.jsx               # Órdenes para preparar; marcar listo
│       ├── VistaPedidos.jsx         # Mesa + orden + en proceso/listo
│       ├── MesasQR.jsx              # Mesas y sus enlaces QR
│       ├── MenuPublico.jsx          # Carta digital para QR y delivery
│       ├── MenuProductos.jsx        # Editar platos, fotografías y precios
│       ├── Delivery.jsx             # Acceso de delivery y configuración
│       ├── Sucursal.jsx             # Inventario, entradas y salidas
│       └── Usuarios.jsx             # Personal y configuración del negocio
```

## ¿Qué archivo debo abrir para cambiar…?

| Lo que quieres modificar | Dónde se hace |
|---|---|
| **Rojo de los botones** | `src/styles.css` → `:root` → `--rojo-principal` |
| **Color de fondo** | `src/styles.css` → `:root` → `--fondo-principal` |
| **Color principal del texto** | `src/styles.css` → `:root` → `--texto-principal` |
| Estilos de botones, tamaños y bordes | `src/styles.css` → `.btn`, `.btn.primary`, `.btn.muted` |
| Menú hamburguesa y opciones | `src/componentes/Navegacion.jsx` → `const nav` |
| Logo de letras y pantalla de acceso | `src/componentes/Navegacion.jsx` → `Login` |
| Panel principal | `src/paginas/PanelPrincipal.jsx` |
| Ventas y botón «Marcar entregado» | `src/paginas/Ventas.jsx` |
| Cocina y botón «Marcar como listo» | `src/paginas/Cocina.jsx` |
| Pantalla pública de estados | `src/paginas/VistaPedidos.jsx` |
| Abrir/cerrar caja | `src/paginas/Caja.jsx` |
| Productos, fotos y precios | `src/paginas/MenuProductos.jsx` y `src/seed.js` |
| Carrito del QR / formulario delivery | `src/paginas/MenuPublico.jsx` |
| Entradas y salidas de inventario | `src/paginas/Sucursal.jsx` |
| Descuento automático por receta | `src/store.jsx` → `payOrder` |
| Usuarios y cuentas nuevas | `src/paginas/Usuarios.jsx` |
| Permisos por rol | `src/store.jsx` → `canAccess` |
| Menú, ingredientes y mesas de ejemplo | `src/seed.js` |
| WhatsApp / nombre del negocio | `src/paginas/Usuarios.jsx` o `src/seed.js` |

## Ejemplo de color

En `src/styles.css` encontrarás este bloque:

```css
:root {
  --rojo-principal: #d92738;   /* Cambia el rojo de los botones principales */
  --fondo-principal: #101014;  /* Cambia el color de fondo */
  --texto-principal: #f5f4f5;  /* Cambia el color del texto */
}
```

En otras reglas CSS, `var(--rojo-principal)` significa que ese elemento utiliza el rojo definido arriba. No tienes que cambiar cada botón uno por uno.

## Flujo del restaurante

1. La caja abre el turno; el cliente pide en la mesa o la cajera crea el pedido.
2. El pedido queda **pendiente de pago**. Antes de pagar se puede editar o cancelar.
3. La cajera confirma el cobro; se descuentan las cantidades de inventario.
4. Cocina ve el pedido aprobado, pulsa **Iniciar preparación** y después **Marcar como listo**.
5. La cajera ve el aviso de recogida y pulsa **Marcar entregado** al llevarlo.
6. Se quita de la pantalla «Vista de pedidos», pero se conserva como venta realizada.

El formulario de delivery solicita **nombre, dirección corta y método de pago**. Después prepara el texto para WhatsApp. **No** solicita cédula ni número de teléfono.

## Recordatorios

- Las fotos y el QR de demostración pueden depender de Internet para cargarse; las órdenes de prueba usan almacenamiento local del navegador.
- Los usuarios y contraseñas son de prueba y no son seguros para datos de un negocio real.
- Si modificas `seed.js` después de haber usado la aplicación, los datos existentes de `localStorage` no se sobrescriben automáticamente.
- El prototipo no sincroniza una cocina física y una caja física en dispositivos distintos. Eso se abordará después con servidor y base de datos.

## Cambios de versión 3: archivos para editar

| Función | Archivo |
|---|---|
| Servicio automático de la tasa BCV, APIs y validaciones | `src/servicios/tasaBCV.js` |
| Actualización cada 30 minutos, guardado de tasa e historial | `src/store.jsx` |
| Mostrar cotización y botón **Actualizar tasa ahora** | `src/paginas/Usuarios.jsx` |
| Calcular pagos mixtos, conversiones y vuelto | `src/paginas/Ventas.jsx` |
| **Recetas de cada producto**, cantidades, costos y guardado | `src/paginas/Recetas.jsx` |
| **Guardar y editar receta** desde Menú | `src/paginas/MenuProductos.jsx` |
| Logo en barra superior, navegación y login | `src/componentes/Navegacion.jsx` |
| Logo en menú de mesas y delivery | `src/paginas/MenuPublico.jsx` |
| Logo en pestaña independiente de seguimiento | `src/paginas/VistaPedidosPublica.jsx` |
| Imagen PNG del logo para React | `src/assets/keiko-logo.png` |
| Icono del navegador | `public/logo-keiko.png` |
| **Mesas con numeración fija**, sin renombrar | `src/paginas/MesasQR.jsx` |
| Estilos de las nuevas pantallas y logotipos | `src/styles.css`, sección **VERSIÓN 3** |

### Si quieres cambiar la fuente de la tasa

Abre `src/servicios/tasaBCV.js`. Allí encontrarás un arreglo llamado `PROVEEDORES` con los enlaces JSON que utiliza la aplicación. El servicio no inventa cifras y guarda la fecha de vigencia. Es necesario estar conectado a internet para consultar esos enlaces. Son proveedores terceros, no una conexión directa con el Banco Central de Venezuela.

### Si quieres editar una receta

Abre `src/paginas/Recetas.jsx`. Los ingredientes y costos se almacenan en `db.ingredients`, y las cantidades **específicas del plato** en `db.products[n].recipe`. Por eso cada receta está asociada al producto exacto que vendes. El costo histórico aproximado del plato se congela durante el cobro en `src/store.jsx`, dentro de `payOrder`.
