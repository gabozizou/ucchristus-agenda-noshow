import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { AgendaServicio } from './agenda.servicio.js';
import {
  AjustarRelojDto,
  CambiarEstadoDto,
  FiltroAgendaDto,
  FiltroCuposDto,
  ResponderOfertaDto,
} from './dto.js';

/**
 * API REST (prefijo /api).
 *   GET   /reloj                      hora simulada y fecha de referencia
 *   PUT   /reloj                      avanzar la hora simulada
 *   GET   /agenda?fecha=AAAA-MM-DD    citas del día con riesgo y acciones permitidas
 *   PATCH /citas/:id/estado           cambiar estado (R1) y liberar cupo (R2)
 *   GET   /recordatorios              citas pendientes de hoy y mañana, por riesgo de inasistencia
 *   POST  /recordatorios/:citaId      marcar que ya se le recordó la cita
 *   GET   /cupos?estado=abierto       cupos liberados con candidato sugerido y motivo
 *   GET   /cupos/:id                  detalle de un cupo
 *   POST  /cupos/:id/ofertas          ofrecer el cupo a la siguiente persona (R3–R5)
 *   POST  /ofertas/:id/respuesta      registrar acepta / rechaza / no_contesta (R5)
 *   GET   /panel                      métricas e historial para la jefa del centro
 *   POST  /demo/reiniciar             volver a los datos iniciales
 */
@Controller()
export class AgendaController {
  constructor(private readonly servicio: AgendaServicio) {}

  @Get('reloj')
  reloj() {
    return this.servicio.reloj();
  }

  @Put('reloj')
  ajustarReloj(@Body() dto: AjustarRelojDto) {
    return this.servicio.ajustarReloj(dto.ahora);
  }

  @Get('agenda')
  agenda(@Query() filtro: FiltroAgendaDto) {
    return this.servicio.agenda(filtro.fecha);
  }

  @Patch('citas/:id/estado')
  cambiarEstado(@Param('id') id: string, @Body() dto: CambiarEstadoDto) {
    return this.servicio.cambiarEstadoCita(id, dto.estado);
  }

  @Get('recordatorios')
  recordatorios() {
    return this.servicio.recordatorios();
  }

  @Post('recordatorios/:citaId')
  @HttpCode(200)
  marcarRecordado(@Param('citaId') citaId: string) {
    return this.servicio.marcarRecordado(citaId);
  }

  @Get('cupos')
  cupos(@Query() filtro: FiltroCuposDto) {
    return this.servicio.cupos(filtro.estado);
  }

  @Get('cupos/:id')
  cupo(@Param('id') id: string) {
    return this.servicio.cupo(id);
  }

  @Post('cupos/:id/ofertas')
  ofrecer(@Param('id') id: string) {
    return this.servicio.ofrecerCupo(id);
  }

  @Post('ofertas/:id/respuesta')
  @HttpCode(200)
  responder(@Param('id') id: string, @Body() dto: ResponderOfertaDto) {
    return this.servicio.responderOferta(id, dto.respuesta);
  }

  @Get('panel')
  panel() {
    return this.servicio.panel();
  }

  @Post('demo/reiniciar')
  @HttpCode(200)
  reiniciar() {
    return this.servicio.reiniciarDemo();
  }
}
