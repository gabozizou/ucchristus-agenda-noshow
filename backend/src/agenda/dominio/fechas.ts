/**
 * Utilidades de fecha sin zona horaria: "AAAA-MM-DD HH:mm" o "AAAA-MM-DD"
 * se convierten a minutos desde 1970 usando UTC como reloj neutro.
 * Así 10:00 siempre es 10:00, corra el servidor donde corra.
 */

const PATRON = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/;

export function aMinutos(fecha: string): number {
  const m = PATRON.exec(fecha.trim());
  if (!m) throw new Error(`Fecha inválida: "${fecha}"`);
  const [, a, mes, d, h = '00', min = '00'] = m;
  return Date.UTC(+a, +mes - 1, +d, +h, +min) / 60_000;
}

export function minutosEntre(desde: string, hasta: string): number {
  return aMinutos(hasta) - aMinutos(desde);
}

/** Dos intervalos [inicio, inicio + duración) se cruzan. */
export function seCruzan(
  inicioA: string,
  duracionA: number,
  inicioB: string,
  duracionB: number,
): boolean {
  const a = aMinutos(inicioA);
  const b = aMinutos(inicioB);
  return a < b + duracionB && b < a + duracionA;
}
