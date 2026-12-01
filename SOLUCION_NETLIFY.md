# Sushi Keiko — Solución para abrir pestañas nuevas en Netlify

## ¿Por qué aparece «Page not found»?

React Router maneja las rutas dentro de la aplicación, pero al abrir una pestaña
nueva, Netlify recibe la dirección directamente. Si no se configura una regla de
redirección, devuelve un 404 para rutas como:

- `/vista-previa` — vista de seguimiento de pedidos.
- `/delivery/pedir` — menú público de delivery.
- `/pedido/mesa-1` — menú de la primera mesa con QR.
- `/principal`, `/ventas`, `/cocina`, `/recetas` — pantallas del sistema.

## Corrección incorporada

Esta versión incluye **dos mecanismos compatibles**:

1. `public/_redirects`: Vite copia esta regla al resultado de compilación `dist/_redirects`.
2. `netlify.toml`: indica el comando de compilación, la carpeta a publicar y la
   misma regla de respaldo para Netlify.

Ambos indican que Netlify debe entregar `index.html` para las rutas de la aplicación.
No cambia los enlaces existentes, ni el almacenamiento local, ni el diseño.

## Para publicar con GitHub

1. Copia los archivos de esta versión a tu repositorio.
2. Abre Netlify → Site configuration → Build & deploy → Build settings.
3. Verifica **Build command:** `npm run build`.
4. Verifica **Publish directory:** `dist` (si la raíz del proyecto es donde está `package.json`).
5. Haz un nuevo deploy.
6. Prueba abriendo directamente `https://TU-SITIO.netlify.app/vista-previa`.

Si tu repositorio tiene la aplicación dentro de una subcarpeta, configura esa
subcarpeta como **Base directory** de Netlify.

## Para publicar manualmente

Desde Visual Studio Code, en la carpeta que contiene `package.json`:

```bash
npm.cmd install
npm.cmd run build
```

Después sube a Netlify **el contenido de `dist`**, no el código fuente sin compilar.
En `dist` debe existir `_redirects` junto a `index.html`.

## Aviso importante sobre las vistas en distintas computadoras

El prototipo guarda datos en `localStorage`. Una pestaña nueva del mismo sitio,
con el mismo navegador y perfil, podrá leerlos. Otra computadora o teléfono **no**
recibirá los pedidos del primero: la sincronización real necesita una base de datos
y un servidor, como acordamos dejar para después.

## Si aún aparece el error

- **404 Page not found:** comprueba que el nuevo deploy se publicó y que
  `dist/_redirects` existe en los archivos publicados.
- **Se abre la pestaña, pero aparece en blanco:** revisa la consola del navegador
  y envía una captura del error; es un problema distinto al 404.
- **El navegador bloquea la ventana emergente:** permite ventanas emergentes para
  el sitio o abre directamente la URL `/vista-previa`.
