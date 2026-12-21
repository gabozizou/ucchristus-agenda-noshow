import type { EstadoCita, Respuesta } from "./api";

const MESES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** "2026-12-17" → "jue 17 dic". Se calcula en UTC para no depender de la zona del navegador. */
export function dia(fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split("-").map(Number);
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${DIAS[semana]} ${d} ${MESES[m - 1]}`;
}

/** "2026-12-17 10:00" → "10:00" */
export const hora = (fechaHora: string) => fechaHora.slice(11, 16);

/** "2026-12-17 10:00" → "jue 17 dic, 10:00" */
export const diaYHora = (fechaHora: string) =>
  `${dia(fechaHora)}, ${hora(fechaHora)}`;

/** "2026-11-28" → "28-11-2026" */
export const fechaCorta = (fecha: string) =>
  fecha.slice(0, 10).split("-").reverse().join("-");

/** Suma minutos a "AAAA-MM-DD HH:mm" sin pasar por la zona horaria del navegador. */
export function sumarMinutos(fechaHora: string, minutos: number): string {
  const [f, h] = fechaHora.split(" ");
  const [a, m, d] = f.split("-").map(Number);
  const [hh, mm] = h.split(":").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d, hh, mm + minutos));
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${dos(t.getUTCMonth() + 1)}-${dos(t.getUTCDate())} ${dos(t.getUTCHours())}:${dos(t.getUTCMinutes())}`;
}

export const NOMBRE_ESTADO: Record<EstadoCita, string> = {
  agendada: "Agendada",
  confirmada: "Confirmada",
  llego: "Llegó",
  atendida: "Atendida",
  cancelada: "Cancelada",
  no_asistio: "No asistió",
};

/** Texto del botón que lleva a cada estado. */
export const ACCION_ESTADO: Record<EstadoCita, string> = {
  agendada: "Agendar",
  confirmada: "Confirmar",
  llego: "Llegó",
  atendida: "Atendida",
  cancelada: "Cancelar",
  no_asistio: "No asistió",
};

/** Íconos de texto: el estado nunca se comunica solo con color. */
export const ICONO_ESTADO: Record<EstadoCita, string> = {
  agendada: "○",
  confirmada: "◉",
  llego: "➜",
  atendida: "✓",
  cancelada: "✕",
  no_asistio: "!",
};

export const NOMBRE_RESPUESTA: Record<Respuesta, string> = {
  acepta: "Aceptó",
  rechaza: "Rechazó",
  no_contesta: "No contestó",
};
