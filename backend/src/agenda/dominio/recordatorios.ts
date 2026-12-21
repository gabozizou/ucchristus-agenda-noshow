import { aMinutos } from './fechas.js';
import { inasistenciasRecientes, INASISTENCIAS_PARA_RIESGO } from './riesgo.js';
import type { Cita, RegistroAsistencia } from './tipos.js';

/**
 * Recordatorios priorizados (punto "suma" del enunciado): a quién llamar primero
 * para recordar su cita, según su riesgo de inasistencia (R7).
 *
 *   alto  → 2 o más inasistencias en los últimos 90 días (marca de riesgo de R7)
 *   medio → 1 inasistencia en ese período
 *   bajo  → ninguna
 *
 * Orden: nivel, luego más inasistencias, luego la cita más próxima.
 * Es una regla transparente a propósito: la secretaria puede entender y explicar
 * por qué llama primero a alguien.
 */
export type NivelRecordatorio = 'alto' | 'medio' | 'bajo';

export interface Recordatorio {
  cita: Cita;
  nivel: NivelRecordatorio;
  inasistencias: string[]; // fechas, de la más antigua a la más reciente
}

const RANGO_NIVEL: Record<NivelRecordatorio, number> = {
  alto: 0,
  medio: 1,
  bajo: 2,
};

/** Solo se recuerdan citas que todavía pueden ocurrir. */
export const ESTADOS_POR_RECORDAR = ['agendada', 'confirmada'] as const;

export function nivelSegunInasistencias(cantidad: number): NivelRecordatorio {
  if (cantidad >= INASISTENCIAS_PARA_RIESGO) return 'alto';
  return cantidad === 1 ? 'medio' : 'bajo';
}

export function priorizarRecordatorios(
  citas: readonly Cita[],
  registros: readonly RegistroAsistencia[],
  fechaReferencia: string,
  desde: string,
): Recordatorio[] {
  return citas
    .filter(
      (c) =>
        (ESTADOS_POR_RECORDAR as readonly string[]).includes(c.estado) &&
        aMinutos(c.fechaHora) > aMinutos(desde),
    )
    .map((cita) => {
      const inasistencias = inasistenciasRecientes(
        cita.pacienteId,
        registros,
        fechaReferencia,
      )
        .map((r) => r.fecha)
        .sort();
      return {
        cita,
        nivel: nivelSegunInasistencias(inasistencias.length),
        inasistencias,
      };
    })
    .sort(
      (a, b) =>
        RANGO_NIVEL[a.nivel] - RANGO_NIVEL[b.nivel] ||
        b.inasistencias.length - a.inasistencias.length ||
        aMinutos(a.cita.fechaHora) - aMinutos(b.cita.fechaHora) ||
        a.cita.citaId.localeCompare(b.cita.citaId),
    );
}
