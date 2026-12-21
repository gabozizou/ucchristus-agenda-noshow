import { aMinutos } from './fechas.js';
import type { RegistroAsistencia } from './tipos.js';

export const DIAS_VENTANA_RIESGO = 90;
export const INASISTENCIAS_PARA_RIESGO = 2;

/**
 * R7: riesgo de inasistencia si la persona tiene 2 o más no_asistio en los
 * 90 días anteriores a la fecha de referencia (ambos extremos incluidos).
 * La fecha de referencia viene de la configuración (16-12-2026), no del reloj real.
 */
export function inasistenciasRecientes(
  pacienteId: string,
  registros: readonly RegistroAsistencia[],
  fechaReferencia: string,
): RegistroAsistencia[] {
  const fin = aMinutos(fechaReferencia.slice(0, 10));
  const inicio = fin - DIAS_VENTANA_RIESGO * 24 * 60;
  return registros.filter((r) => {
    if (r.pacienteId !== pacienteId || r.estadoFinal !== 'no_asistio')
      return false;
    const f = aMinutos(r.fecha);
    return f >= inicio && f <= fin;
  });
}

export function tieneRiesgoInasistencia(
  pacienteId: string,
  registros: readonly RegistroAsistencia[],
  fechaReferencia: string,
): boolean {
  return (
    inasistenciasRecientes(pacienteId, registros, fechaReferencia).length >=
    INASISTENCIAS_PARA_RIESGO
  );
}

/** Todos los pacientes en riesgo, calculado una sola vez para pintar la agenda. */
export function pacientesEnRiesgo(
  registros: readonly RegistroAsistencia[],
  fechaReferencia: string,
): Set<string> {
  const ids = new Set(registros.map((r) => r.pacienteId));
  return new Set(
    [...ids].filter((id) =>
      tieneRiesgoInasistencia(id, registros, fechaReferencia),
    ),
  );
}
