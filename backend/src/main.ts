import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { ACCESS_COOKIE } from './auth/cookies';

async function bootstrap() {
  // rawBody: Stripe webhook signatures are checked against the exact bytes sent (PAY-01).
  const app = await NestFactory.create(AppModule, { rawBody: true });

  configureApp(app);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('GIU Travel Planning and Booking Platform API')
    .setDescription('Milestone 1 backend API documentation')
    .setVersion('1.0')
    .addCookieAuth(ACCESS_COOKIE)
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
