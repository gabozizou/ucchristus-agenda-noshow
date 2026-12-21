import { Module } from '@nestjs/common';
import { AgendaModule } from './agenda/agenda.module.js';
import { DbModule } from './db/db.module.js';
import { SaludController } from './salud.controller.js';

@Module({
  imports: [DbModule, AgendaModule],
  controllers: [SaludController],
})
export class AppModule {}
