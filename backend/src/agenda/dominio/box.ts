import { ReglaNegocioError } from './errores.js';
import { seCruzan } from './fechas.js';
import { ocupaHorario } from './lista-espera.js';
import type { Cita } from './tipos.js';

/**
 * R6: dos citas activas no pueden ocupar el mismo box a la misma hora.
 * Se compara el intervalo completo (inicio + duración), no solo la hora de inicio.
 * Una cita cancelada o no_asistio ya no ocupa el box.
 */
export function validarBoxLibre(nueva: Cita, citas: readonly Cita[]): void {
  const choque = citas.find(
    (c) =>
      c.citaId !== nueva.citaId &&
      c.centroId === nueva.centroId &&
      c.box === nueva.box &&
      ocupaHorario(c) &&
      seCruzan(c.fechaHora, c.duracionMin, nueva.fechaHora, nueva.duracionMin),
  );
  if (choque) {
    throw new ReglaNegocioError(
      'R6',
      `El box ${nueva.box} ya está ocupado por la cita ${choque.citaId} a las ${choque.fechaHora}.`,
    );
  }
}
