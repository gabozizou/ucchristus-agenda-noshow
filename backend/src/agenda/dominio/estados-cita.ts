import { ReglaNegocioError } from './errores.js';
import { minutosEntre } from './fechas.js';
import type { Cita, EstadoCita } from './tipos.js';

/**
 * R1: agendada → confirmada → llego → atendida.
 * Desde agendada o confirmada se puede pasar a cancelada o no_asistio.
 * Cualquier otro cambio se rechaza (incluido agendada → llego, que salta
 * la confirmación, y cualquier salida de un estado final).
 */
const TRANSICIONES: Record<EstadoCita, readonly EstadoCita[]> = {
  agendada: ['confirmada', 'cancelada', 'no_asistio'],
  confirmada: ['llego', 'cancelada', 'no_asistio'],
  llego: ['atendida'],
  atendida: [],
  cancelada: [],
  no_asistio: [],
};

/** Estados a los que puede pasar una cita: la interfaz muestra solo esos botones. */
export function transicionesDesde(estado: EstadoCita): readonly EstadoCita[] {
  return TRANSICIONES[estado];
}

export function transicionPermitida(
  desde: EstadoCita,
  hacia: EstadoCita,
): boolean {
  return TRANSICIONES[desde].includes(hacia);
}

/** Margen mínimo para que una cancelación libere el cupo (R2). */
export const MINUTOS_MINIMOS_PARA_LIBERAR = 60;

export interface ResultadoCambioEstado {
  cita: Cita;
  /** true si el cambio libera un cupo que se puede ofrecer (R2). */
  liberaCupo: boolean;
}

/**
 * Aplica un cambio de estado. `ahora` es la hora simulada del sistema:
 * nunca se usa el reloj real, porque los datos están fijados al 16-12-2026.
 */
export function cambiarEstado(
  cita: Cita,
  nuevoEstado: EstadoCita,
  ahora: string,
): ResultadoCambioEstado {
  if (!transicionPermitida(cita.estado, nuevoEstado)) {
    throw new ReglaNegocioError(
      'R1',
      `La cita ${cita.citaId} no puede pasar de "${cita.estado}" a "${nuevoEstado}".`,
    );
  }
  return {
    cita: { ...cita, estado: nuevoEstado },
    liberaCupo: liberaCupo(cita, nuevoEstado, ahora),
  };
}

/**
 * R2: solo una cancelación con 60 minutos o más de anticipación libera el cupo.
 * Con 60 minutos exactos sí se libera ("faltan 60 minutos o más").
 * Un no_asistio nunca libera, porque la hora ya pasó.
 */
export function liberaCupo(
  cita: Cita,
  nuevoEstado: EstadoCita,
  ahora: string,
): boolean {
  if (nuevoEstado !== 'cancelada') return false;
  return minutosEntre(ahora, cita.fechaHora) >= MINUTOS_MINIMOS_PARA_LIBERAR;
}
