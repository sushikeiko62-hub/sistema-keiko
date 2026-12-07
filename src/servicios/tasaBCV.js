import {tasaOperativaBs,REGLA_BS} from '../lib/redondeoBs.js';
/**
 * SERVICIO DE TASA BCV — src/servicios/tasaBCV.js
 *
 * Esta función se conecta a fuentes JSON públicas que publican el tipo de
 * cambio oficial EUR/VES divulgado por el Banco Central de Venezuela.
 *
 * NO usa el tipo de cambio paralelo y NO inventa una tasa si no hay internet.
 * No es una conexión oficial del BCV: las dos API son independientes del banco.
 *
 * Fuentes y formato:
 *   https://bcv.today/api/v1/rate.json
 *   https://ve.dolarapi.com/v1/euros/oficial
 *
 * Este servicio se puede reemplazar en el futuro por un backend propio.
 */

const PROVEEDORES = [
  {
    nombre: 'BCV Today (datos BCV)',
    url: 'https://bcv.today/api/v1/rate.json',
    interpretar: data => ({
      tasa: Number(data.EUR),
      fechaVigencia: data.effective_date || data.date || null,
      fechaPublicacion: data.updated_at || null
    })
  },
  {
    nombre: 'DolarAPI (euro oficial BCV)',
    url: 'https://ve.dolarapi.com/v1/euros/oficial',
    interpretar: data => ({
      tasa: Number(data.promedio),
      fechaVigencia: data.fechaActualizacion?.slice(0, 10) || null,
      fechaPublicacion: data.fechaActualizacion || null
    })
  }
];

// CONSULTA CON LÍMITE DE TIEMPO: evita que el panel quede esperando para siempre.
async function consultarJson(url) {
  const controlador = new AbortController();
  const reloj = setTimeout(() => controlador.abort(), 7000);

  try {
    const respuesta = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controlador.signal,
      headers: { Accept: 'application/json' }
    });

    if (!respuesta.ok) throw Error(`HTTP ${respuesta.status}`);
    return await respuesta.json();
  } finally {
    clearTimeout(reloj);
  }
}

// DESCARGAR TASA: prueba una segunda fuente si la primera no está disponible.
export async function obtenerTasaBCV() {
  for (const proveedor of PROVEEDORES) {
    try {
      const json = await consultarJson(proveedor.url);
      if (json?.moneda && String(json.moneda).toUpperCase() !== 'EUR') throw Error('El proveedor devolvió otra moneda.');
      const datos = proveedor.interpretar(json);

      // Validamos el resultado antes de guardarlo para no convertir montos con datos vacíos.
      if (!Number.isFinite(datos.tasa) || datos.tasa <= 0 || datos.tasa > 1000000) {
        throw Error('El proveedor devolvió una tasa inválida.');
      }

      if (!datos.fechaVigencia || Number.isNaN(Date.parse(datos.fechaVigencia))) {
        throw Error('El proveedor no indicó una fecha válida.');
      }

      return {
        bsPerUsd: tasaOperativaBs(datos.tasa), // Campo legacy: referencia Bs por EUR aplicada a precios en USD; requiere migración explícita.
        meta: {
          fuente: proveedor.nombre,
          tasaOriginal:datos.tasa,reglaRedondeo:REGLA_BS,
          moneda: 'EUR',
          url: proveedor.url,
          fechaVigencia: datos.fechaVigencia,
          fechaPublicacion: datos.fechaPublicacion,
          consultadoEn: new Date().toISOString()
        }
      };
    } catch (error) {
      // Si una fuente falla por CORS, conexión u otro problema, intenta la siguiente.
      console.warn(`No se pudo consultar ${proveedor.nombre}:`, error);
    }
  }

  throw Error('No se pudo consultar la tasa BCV por internet.');
}

// INDICA SI TENEMOS UNA TASA OBTENIDA DE UNA FUENTE REMOTA, NO UNA CIFRA MANUAL.
export function hayTasaVerificada(settings) {
  return Number.isFinite(Number(settings?.bsPerUsd))
    && Number(settings?.bsPerUsd) > 0
    && Boolean(settings?.bcvRateMeta?.consultadoEn)
    && Boolean(settings?.bcvRateMeta?.fuente)
    && settings?.bcvRateMeta?.moneda === 'EUR';
}

// COMPRUEBA QUE LA COTIZACIÓN NO ESTÁ CADUCADA PARA INFORMAR AL USUARIO.
export function tasaPuedeEstarDesactualizada(settings) {
  if (!hayTasaVerificada(settings)) return true;
  const fecha = settings.bcvRateMeta.fechaVigencia;
  const epoch = Date.parse(fecha);
  if (!Number.isFinite(epoch)) return true;
  const antiguedadDias = (Date.now() - epoch) / (24 * 60 * 60 * 1000);
  return antiguedadDias > 3;
}
