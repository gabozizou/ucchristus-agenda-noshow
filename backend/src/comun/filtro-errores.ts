import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ReglaNegocioError } from '../agenda/dominio/index.js';

/** Códigos de Postgres que corresponden a una regla protegida por la base. */
const ERRORES_PG: Record<string, string> = {
  '23P01': 'R6', // restricción de exclusión: box ocupado
  '23505': 'R5', // índice único: oferta duplicada o segunda pendiente
  P0001: 'R5', // trigger: oferta que no se puede cambiar ni borrar
};

/**
 * Respuesta uniforme de errores:
 *   409 { regla, mensaje }  cuando se rompe una regla de negocio
 *   4xx { mensaje }          errores HTTP (404, 400 de validación)
 *   500 { mensaje }          errores inesperados, sin detalles internos
 */
@Catch()
export class FiltroErrores implements ExceptionFilter {
  private readonly logger = new Logger('Errores');

  catch(error: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (error instanceof ReglaNegocioError) {
      res
        .status(HttpStatus.CONFLICT)
        .json({ regla: error.regla, mensaje: error.message });
      return;
    }

    if (error instanceof HttpException) {
      const cuerpo = error.getResponse();
      const mensaje =
        typeof cuerpo === 'string'
          ? cuerpo
          : ((cuerpo as { message?: unknown }).message ?? error.message);
      res.status(error.getStatus()).json({ mensaje });
      return;
    }

    const codigo = (error as { code?: string }).code;
    if (codigo && ERRORES_PG[codigo]) {
      res
        .status(HttpStatus.CONFLICT)
        .json({ regla: ERRORES_PG[codigo], mensaje: (error as Error).message });
      return;
    }

    this.logger.error(error);
    res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ mensaje: 'Error interno' });
  }
}
