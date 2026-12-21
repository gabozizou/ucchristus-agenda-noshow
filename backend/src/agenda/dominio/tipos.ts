/**
 * Tipos del dominio. Las fechas se manejan como texto local de Chile
 * ("AAAA-MM-DD HH:mm"), igual que en los archivos del paquete, para no
 * depender de la zona horaria del servidor.
 */

export type EstadoCita =
  | 'agendada'
  | 'confirmada'
  | 'llego'
  | 'atendida'
  | 'cancelada'
  | 'no_asistio';

export type Prioridad = 'Alta' | 'Media' | 'Baja';

export type RespuestaOferta = 'acepta' | 'rechaza' | 'no_contesta';

export interface Cita {
  citaId: string;
  fechaHora: string; // "2026-12-17 10:00"
  duracionMin: number;
  profesionalId: string;
  box: string;
  centroId: string;
  especialidadCodigo: number; // código Norma Técnica N°231
  pacienteId: string;
  estado: EstadoCita;
}

export interface EntradaListaEspera {
  pacienteId: string;
  especialidadCodigo: number;
  prioridad: Prioridad;
  fechaIngreso: string; // "2026-11-28"
  centroId: string;
}

export interface CupoLiberado {
  cupoId: string;
  citaOrigenId: string;
  centroId: string;
  especialidadCodigo: number;
  fechaHora: string;
  duracionMin: number;
  profesionalId: string;
  box: string;
}

export interface Oferta {
  ofertaId: string;
  cupoId: string;
  pacienteId: string;
  ofrecidaEn: string;
  respuesta: RespuestaOferta | null; // null = pendiente
  respondidaEn: string | null;
}

export interface RegistroAsistencia {
  pacienteId: string;
  fecha: string; // "2026-11-20"
  estadoFinal: 'asistio' | 'no_asistio' | 'cancelada';
}
