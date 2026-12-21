import { ReglaNegocioError } from './errores.js';
import type { CupoLiberado, Oferta, RespuestaOferta } from './tipos.js';

/**
 * R5: cada oferta (a quién, cuándo y qué respondió) queda registrada.
 * Las ofertas no se editan ni se borran: solo se agregan, y la respuesta
 * se registra una sola vez.
 */
export function crearOferta(
  ofertaId: string,
  cupo: CupoLiberado,
  pacienteId: string,
  ahora: string,
  ofertasDelCupo: readonly Oferta[],
): Oferta {
  if (ofertasDelCupo.some((o) => o.respuesta === null)) {
    throw new ReglaNegocioError(
      'R5',
      `El cupo ${cupo.cupoId} ya tiene una oferta sin respuesta.`,
    );
  }
  if (ofertasDelCupo.some((o) => o.respuesta === 'acepta')) {
    throw new ReglaNegocioError(
      'R5',
      `El cupo ${cupo.cupoId} ya fue aceptado.`,
    );
  }
  return {
    ofertaId,
    cupoId: cupo.cupoId,
    pacienteId,
    ofrecidaEn: ahora,
    respuesta: null,
    respondidaEn: null,
  };
}

export function registrarRespuesta(
  oferta: Oferta,
  respuesta: RespuestaOferta,
  ahora: string,
): Oferta {
  if (oferta.respuesta !== null) {
    throw new ReglaNegocioError(
      'R5',
      `La oferta ${oferta.ofertaId} ya tiene respuesta ("${oferta.respuesta}") y no se puede cambiar.`,
    );
  }
  return { ...oferta, respuesta, respondidaEn: ahora };
}

export type EstadoCupo = 'abierto' | 'recuperado' | 'perdido';

/**
 * Estado del cupo según sus ofertas: recuperado si alguien aceptó; perdido si
 * no quedan candidatos o ya pasó la hora; abierto en otro caso.
 */
export function estadoDelCupo(
  ofertasDelCupo: readonly Oferta[],
  quedanCandidatos: boolean,
  yaPasoLaHora: boolean,
): EstadoCupo {
  if (ofertasDelCupo.some((o) => o.respuesta === 'acepta')) return 'recuperado';
  const hayPendiente = ofertasDelCupo.some((o) => o.respuesta === null);
  if (yaPasoLaHora || (!hayPendiente && !quedanCandidatos)) return 'perdido';
  return 'abierto';
}
