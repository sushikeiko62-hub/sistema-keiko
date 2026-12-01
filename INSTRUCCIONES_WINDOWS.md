# Iniciar Sushi Keiko en Windows — Visual Studio Code

## 1. Abrir el proyecto

1. Extrae completamente el ZIP en una carpeta (no trabajes dentro del archivo comprimido).
2. Abre **Visual Studio Code → Archivo → Abrir carpeta** y elige la carpeta `sushi-keiko-prototipo`.
3. Asegúrate de tener **Node.js** instalado. En una terminal, prueba `node -v`.

## 2. Si PowerShell bloquea npm por «Execution Policy»

Si te aparece un error parecido a:

```text
npm.ps1 cannot be loaded because running scripts is disabled on this system
```

no necesitas desactivar la seguridad de tu computadora.

**Opción recomendada A: usar npm.cmd en la terminal de VS Code**

```powershell
npm.cmd install
npm.cmd run dev
```

**Opción recomendada B: cambiar el perfil de la terminal a Símbolo del sistema**

1. En Visual Studio Code abre **Terminal → Select Default Profile**.
2. Escoge **Command Prompt / Símbolo del sistema (cmd)**.
3. Abre una **nueva** terminal e ingresa:

```cmd
npm install
npm run dev
```

**Opción C: iniciar con doble clic**

Ejecuta `INICIAR_SUSHI_KEIKO.cmd` desde la carpeta del proyecto. El archivo comprueba si Node.js está instalado y ejecuta `npm.cmd`, para evitar el problema habitual del script `npm.ps1` de PowerShell.

## 3. Ver la página

La terminal mostrará un enlace local, habitualmente `http://localhost:5173`. Ábrelo en tu navegador.

Si sale `npm no se reconoce` o `node no se reconoce`, necesitas instalar Node.js y volver a abrir Visual Studio Code. Si sale otro error, toma una captura con el mensaje exacto para identificarlo.

**No** utilices `Set-ExecutionPolicy Unrestricted` ni desactives todas las restricciones del equipo para probar este proyecto.
