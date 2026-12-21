import { Controller, Get, Inject } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL } from './db/db.module.js';

/** GET /api/salud: confirma que la API responde y que la base está disponible. */
@Controller('salud')
export class SaludController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get()
  async salud() {
    await this.pool.query('SELECT 1');
    return { estado: 'ok' };
  }
}
