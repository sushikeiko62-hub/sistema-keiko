// El sondeo ligero NO reemplaza el snapshot autorizado: solo evita
// volver a descargar las imagenes/base de datos cuando no hubo cambios.
export function needsFullCloudSnapshot(probe, revision, workSession, deliveryDrivers) {
  if (!probe || !Number.isSafeInteger(Number(probe.revision))) return true;
  return Number(probe.revision) !== Number(revision)
    || JSON.stringify(probe.workSession ?? null) !== JSON.stringify(workSession ?? null)
    || JSON.stringify(probe.deliveryDrivers ?? []) !== JSON.stringify(deliveryDrivers ?? []);
}
