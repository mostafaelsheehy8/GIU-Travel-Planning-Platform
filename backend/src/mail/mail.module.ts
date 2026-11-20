import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MAILER } from './mail.port';
import { SmtpMailer } from './smtp.mailer';

@Module({
  providers: [
    {
      provide: MAILER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new SmtpMailer(config),
    },
  ],
  exports: [MAILER],
})
export class MailModule {}
