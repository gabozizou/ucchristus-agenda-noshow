import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configurarApp } from './configurar-app.js';

async function bootstrap() {
  const app = configurarApp(await NestFactory.create(AppModule));
  const puerto = process.env.PORT ?? 3000;
  await app.listen(puerto);
  console.log(`API lista en http://localhost:${puerto}/api`);
}
await bootstrap();
