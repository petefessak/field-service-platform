import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api', { exclude: ['health'] });
  // Browser apps (office app, later the portal) call the API from their own origin.
  app.enableCors({
    origin: (process.env.WEB_ORIGINS ?? 'http://localhost:3001').split(',').map((o) => o.trim()),
    allowedHeaders: ['authorization', 'content-type', 'x-staff-id'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });
  await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();
