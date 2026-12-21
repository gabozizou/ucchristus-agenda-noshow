import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { FiltroErrores } from './comun/filtro-errores.js';

/** Configuración común a main.ts y a las pruebas e2e, para probar la app tal como corre. */
export function configurarApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  app.enableCors({ origin: process.env.CORS_ORIGIN?.split(',') ?? true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new FiltroErrores());
  app.enableShutdownHooks();
  return app;
}
