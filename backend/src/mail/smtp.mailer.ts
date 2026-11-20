import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { Mailer, MailMessage } from './mail.port';

/**
 * Sends through SMTP when SMTP_HOST is set. In development point it at a test
 * inbox such as Mailpit (SMTP_HOST=localhost, SMTP_PORT=1025, web UI on 8025),
 * so no real email leaves the machine.
 *
 * Without SMTP_HOST outside production, the message is written to the server
 * log instead, so the links can still be tested from Swagger. In production
 * without SMTP_HOST nothing is sent and an error is logged.
 */
export class SmtpMailer implements Mailer {
  private readonly logger = new Logger('Mailer');
  private readonly transporter: Transporter | null;
  private readonly from: string;
  private readonly production: boolean;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    this.from = config.get<string>('MAIL_FROM') ?? 'no-reply@localhost';
    this.production = config.get<string>('NODE_ENV') === 'production';
    this.transporter = host
      ? createTransport({
          host,
          port: Number(config.get<string>('SMTP_PORT') ?? 587),
          secure: Number(config.get<string>('SMTP_PORT')) === 465,
          auth: user
            ? { user, pass: config.get<string>('SMTP_PASS') ?? '' }
            : undefined,
        })
      : null;
  }

  async send(message: MailMessage): Promise<void> {
    if (this.transporter) {
      await this.transporter.sendMail({ from: this.from, ...message });
      return;
    }
    if (this.production) {
      this.logger.error(
        `SMTP_HOST is not set; email to ${message.to} not sent`,
      );
      return;
    }
    this.logger.log(
      `SMTP_HOST is not set; email not sent.\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`,
    );
  }
}
