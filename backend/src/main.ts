import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configurarApp } from './configurar-app.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configurarApp(app);

  // En producción (Docker / Render) la API también sirve la interfaz ya compilada,
  // así todo queda en una sola URL y no hace falta configurar CORS.
  const frontend = process.env.FRONTEND_DIR
    ? resolve(process.env.FRONTEND_DIR)
    : null;
  if (frontend && existsSync(frontend)) app.useStaticAssets(frontend);

  const puerto = process.env.PORT ?? 3000;
  await app.listen(puerto);
  console.log(
    `API lista en http://localhost:${puerto}/api${frontend ? ` · interfaz en http://localhost:${puerto}` : ''}`,
  );
}
await bootstrap();
