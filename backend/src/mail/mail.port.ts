/**
 * Sends an email (ACC-02, ACC-07). Owned by Member 1; Member 6 can reuse it for
 * GEN-01-B instead of adding a second mail sender.
 */
export const MAILER = Symbol('MAILER');

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
