import { aMinutos, seCruzan } from './fechas.js';
import type {
  Cita,
  CupoLiberado,
  EntradaListaEspera,
  Oferta,
  Prioridad,
} from './tipos.js';

const RANGO_PRIORIDAD: Record<Prioridad, number> = {
  Alta: 0,
  Media: 1,
  Baja: 2,
};

/** Estados en que una cita todavía ocupa la hora del paciente o del box. */
export const ESTADOS_QUE_OCUPAN = [
  'agendada',
  'confirmada',
  'llego',
  'atendida',
] as const;

export function ocupaHorario(cita: Cita): boolean {
  return (ESTADOS_QUE_OCUPAN as readonly string[]).includes(cita.estado);
}

/**
 * R3: prioridad clínica (Alta, Media, Baja) y, a igual prioridad,
 * fecha de ingreso más antigua primero. El paciente_id desempata para que
 * el orden sea siempre el mismo (determinista).
 */
export function compararListaEspera(
  a: EntradaListaEspera,
  b: EntradaListaEspera,
): number {
  return (
    RANGO_PRIORIDAD[a.prioridad] - RANGO_PRIORIDAD[b.prioridad] ||
    aMinutos(a.fechaIngreso) - aMinutos(b.fechaIngreso) ||
    a.pacienteId.localeCompare(b.pacienteId)
  );
}

export function ordenarListaEspera(
  lista: readonly EntradaListaEspera[],
): EntradaListaEspera[] {
  return [...lista].sort(compararListaEspera);
}

export type MotivoDescarte =
  'otra_especialidad' | 'otro_centro' | 'cita_a_esa_hora' | 'ya_ofrecido';

export interface Evaluacion {
  entrada: EntradaListaEspera;
  elegible: boolean;
  motivo: MotivoDescarte | null;
}

/**
 * R4 y R5: evalúa a cada persona de la lista para un cupo.
 * - Debe esperar la misma especialidad en el mismo centro.
 * - No puede tener otra cita activa que se cruce con ese horario
 *   (de cualquier especialidad: ver ejemplo PAC-060 en Dermatología).
 * - Si ya se le ofreció este cupo (rechazó o no contestó), se pasa a la siguiente.
 */
export function evaluarParaCupo(
  cupo: CupoLiberado,
  lista: readonly EntradaListaEspera[],
  citas: readonly Cita[],
  ofertasDelCupo: readonly Oferta[],
): Evaluacion[] {
  const yaOfrecidos = new Set(ofertasDelCupo.map((o) => o.pacienteId));

  return ordenarListaEspera(lista)
    .filter((e) => e.especialidadCodigo === cupo.especialidadCodigo)
    .map((entrada) => {
      let motivo: MotivoDescarte | null = null;
      if (entrada.centroId !== cupo.centroId) motivo = 'otro_centro';
      else if (yaOfrecidos.has(entrada.pacienteId)) motivo = 'ya_ofrecido';
      else if (tieneCitaQueSeCruza(entrada.pacienteId, cupo, citas))
        motivo = 'cita_a_esa_hora';
      return { entrada, elegible: motivo === null, motivo };
    });
}

function tieneCitaQueSeCruza(
  pacienteId: string,
  cupo: CupoLiberado,
  citas: readonly Cita[],
): boolean {
  return citas.some(
    (c) =>
      c.pacienteId === pacienteId &&
      ocupaHorario(c) &&
      seCruzan(c.fechaHora, c.duracionMin, cupo.fechaHora, cupo.duracionMin),
  );
}

/** Las personas elegibles, en el orden en que se les debe ofrecer el cupo. */
export function candidatosParaCupo(
  cupo: CupoLiberado,
  lista: readonly EntradaListaEspera[],
  citas: readonly Cita[],
  ofertasDelCupo: readonly Oferta[],
): EntradaListaEspera[] {
  return evaluarParaCupo(cupo, lista, citas, ofertasDelCupo)
    .filter((e) => e.elegible)
    .map((e) => e.entrada);
}

export function siguienteCandidato(
  cupo: CupoLiberado,
  lista: readonly EntradaListaEspera[],
  citas: readonly Cita[],
  ofertasDelCupo: readonly Oferta[],
): EntradaListaEspera | null {
  return candidatosParaCupo(cupo, lista, citas, ofertasDelCupo)[0] ?? null;
}

/** Texto para la secretaria: por qué esta persona va primero. */
export function explicarOrden(e: EntradaListaEspera): string {
  const [a, m, d] = e.fechaIngreso.split('-');
  return `Prioridad ${e.prioridad}, en espera desde el ${d}-${m}-${a}`;
}
