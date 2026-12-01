# Avance sobre Sushi Keiko V3

**Incluido en esta revisión de demostración:**
- Conserva React + Vite, archivos originales, logo, menú visual con fotografías,
  buscador de productos y caja de la V3.
- Apartados **Usuarios** y **Configuraciones** separados en navegación.
- Administrador, casillas de permisos individuales por pantalla y navegación
  filtrada, sin garantizar seguridad de servidor en modo local.
- Ventana que pide usuario y contraseña de dueño/administrador antes de anular
  una comanda desde caja. Registra el intento aprobado en auditoría local.
- Apartados de Sucursales, Personal y nómina, Menú empleados y Reportes.
- Consumo de empleados al **precio normal**. Se solicita autorización,
  se registra, descuenta inventario y queda como pendiente de nómina sin sumar
  efectivo a caja. La deducción se marca una única vez.
- Reporte gráfico en pantalla y opción Imprimir → Guardar como PDF;
  CSV para Excel. Es una implementación de prueba, aún faltan reportes completos.
- Descarga de respaldo JSON e importación/reinicio de datos de demo con
  autorización. No equivale a copia de seguridad de una base central.
- Migración SQL inicial para PostgreSQL en Supabase con esquema de operaciones
  de las distintas sucursales y RLS de lectura.

**Pendiente antes de producción:** integración real con Auth/PostgreSQL en cada
pantalla; transacciones seguras, permisos del servidor, autorización por
revalidación real, almacenamiento de archivos, backups automáticos cloud,
offline sincronizado y pruebas integrales; mejorar delivery, mermas y PDFs.
