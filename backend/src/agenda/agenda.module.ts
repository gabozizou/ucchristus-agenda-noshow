import { Module } from '@nestjs/common';
import { AgendaController } from './agenda.controller.js';
import { AgendaRepositorio } from './agenda.repositorio.js';
import { AgendaServicio } from './agenda.servicio.js';

@Module({
  controllers: [AgendaController],
  providers: [AgendaRepositorio, AgendaServicio],
})
export class AgendaModule {}
