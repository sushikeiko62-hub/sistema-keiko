# V5.13 — servicio de mesa y comandas abiertas

**Rama de revisión, no publicada.** La aplicación y SQL deben desplegarse juntos, SQL primero, después de pasar pruebas aisladas en PostgreSQL y navegador; QA está hibernado. No publicar sin verificar compatibilidad de funciones y respaldos.

- El QR y la caja registran observaciones independientes por línea, incluyendo para llevar.
- La primera tanda y las siguientes comparten cuenta y mesa. Caja envía cada tanda; cocina inicia y marca lista; caja confirma entrega. Pago único al final (todas las tandas entregadas).
- Cada tanda descuenta ingredientes al enviarla y congela receta/costo. El cobro solo registra dinero; no vuelve a descontar stock. Las órdenes históricas y delivery conservan su flujo original.
- El QR utiliza un recibo por tanda para reintentos; no publica notas ni precios de otros clientes.
- Los descuentos se vuelven a autorizar si se agregan productos.
- Las tandas nuevas requieren internet. Caja conserva la solicitud y su recibo en el navegador si hay una respuesta incierta; se debe confirmar esa misma tanda antes de registrar otra o cobrar. El flujo sin mesa seleccionada conserva el pedido habitual de mostrador. El sistema no permite anular una cuenta una vez enviada una tanda a cocina; modificaciones o anulaciones de consumo servido requerirán un flujo autorizado de reversos/mermas, fuera de este cambio.
- Las notas no alteran automáticamente la receta ni garantizan ausencia de alérgenos; cocina debe confirmar las instrucciones y contaminación cruzada.
- El script `qa/sql/comandas_abiertas_v513.sql` sustituye funciones de la versión principal inspeccionada; aplicar únicamente tras validar que no hay funciones más recientes y guardar respaldo de las funciones previas. La prueba SQL usa datos ficticios en CI.

Pruebas: `npm test`, `npm run build` y `qa/sql/test_comandas_abiertas_v513.sql`. Antes de publicar, probar QR real, una mesa en cada sucursal y pago mixto con caja abierta. Si la rama QA o CI falla, corregir y volver a probar; no mezclar ni publicar en producción.
