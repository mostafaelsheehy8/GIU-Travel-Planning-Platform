import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { Mailer, MailMessage } from './mail.port';

/** Brevo's transactional email API, used when BREVO_API_KEY is set. */
export const BREVO_SEND_URL = 'https://api.brevo.com/v3/smtp/email';

/**
 * Sends through SMTP when SMTP_HOST is set. In development point it at a test
 * inbox such as Mailpit (SMTP_HOST=localhost, SMTP_PORT=1025, web UI on 8025),
 * so no real email leaves the machine.
 *
 * Without SMTP_HOST outside production, the message is written to the server
 * log instead, so the links can still be tested from Swagger. In production
 * without SMTP_HOST nothing is sent and an error is logged.
 *
 * With BREVO_API_KEY set, it sends through Brevo's HTTPS API instead, for hosts
 * that block SMTP (Railway's Hobby plan). MAIL_FROM must be a verified sender.
 */
export class SmtpMailer implements Mailer {
  private readonly logger = new Logger('Mailer');
  private readonly transporter: Transporter | null;
  private readonly from: string;
  private readonly production: boolean;
  private readonly brevoKey: string | undefined;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    this.from = config.get<string>('MAIL_FROM') ?? 'no-reply@localhost';
    this.production = config.get<string>('NODE_ENV') === 'production';
    this.brevoKey = config.get<string>('BREVO_API_KEY') || undefined;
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
    if (this.brevoKey) {
      await this.sendWithBrevo(this.brevoKey, message);
      return;
    }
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

  private async sendWithBrevo(key: string, message: MailMessage) {
    // MAIL_FROM is "Name <address>" or a plain address.
    const named = /^(.*)<([^>]+)>\s*$/.exec(this.from);
    const sender = named
      ? { name: named[1].trim() || undefined, email: named[2].trim() }
      : { email: this.from.trim() };
    const res = await fetch(BREVO_SEND_URL, {
      method: 'POST',
      headers: {
        'api-key': key,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
      }),
      // Fail fast: sign-up waits for this send.
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(
        `Brevo send failed: ${res.status} ${detail.slice(0, 200)}`.trim(),
      );
    }
  }
}
