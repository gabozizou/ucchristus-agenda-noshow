import { IsIn, IsOptional, Matches } from 'class-validator';
import type { EstadoCita, RespuestaOferta } from './dominio/index.js';

const ESTADOS: EstadoCita[] = [
  'agendada',
  'confirmada',
  'llego',
  'atendida',
  'cancelada',
  'no_asistio',
];
const RESPUESTAS: RespuestaOferta[] = ['acepta', 'rechaza', 'no_contesta'];

export class CambiarEstadoDto {
  @IsIn(ESTADOS, { message: `estado debe ser uno de: ${ESTADOS.join(', ')}` })
  estado: EstadoCita;
}

export class ResponderOfertaDto {
  @IsIn(RESPUESTAS, {
    message: `respuesta debe ser una de: ${RESPUESTAS.join(', ')}`,
  })
  respuesta: RespuestaOferta;
}

export class AjustarRelojDto {
  @Matches(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, {
    message: 'ahora debe tener el formato "AAAA-MM-DD HH:mm"',
  })
  ahora: string;
}

export class FiltroAgendaDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'fecha debe tener el formato "AAAA-MM-DD"',
  })
  fecha?: string;
}

export class FiltroCuposDto {
  @IsOptional()
  @IsIn(['abierto', 'recuperado', 'perdido'])
  estado?: 'abierto' | 'recuperado' | 'perdido';
}
