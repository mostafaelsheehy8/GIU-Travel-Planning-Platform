import { ConfigService } from '@nestjs/config';
import { BREVO_SEND_URL, SmtpMailer } from './smtp.mailer';

const sendMail = jest.fn();
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail })),
}));

const MESSAGE = { to: 'user@example.test', subject: 'Verify', text: 'Link' };

const mailer = (env: Record<string, string>) =>
  new SmtpMailer({
    get: (name: string) => env[name],
  } as unknown as ConfigService);

describe('SmtpMailer', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  beforeEach(() => {
    fetchMock.mockReset();
    sendMail.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  it('sends through Brevo when BREVO_API_KEY is set', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 201 } as Response);

    await mailer({
      BREVO_API_KEY: 'test-key',
      MAIL_FROM: 'GIU Travel <sender@example.test>',
      SMTP_HOST: 'smtp.example.test',
    }).send(MESSAGE);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(BREVO_SEND_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'api-key': 'test-key',
      'content-type': 'application/json',
      accept: 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { name: 'GIU Travel', email: 'sender@example.test' },
      to: [{ email: 'user@example.test' }],
      subject: 'Verify',
      textContent: 'Link',
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('throws with the status when Brevo answers an error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'Key not found',
    } as Response);

    await expect(
      mailer({
        BREVO_API_KEY: 'bad',
        MAIL_FROM: 'sender@example.test',
      }).send(MESSAGE),
    ).rejects.toThrow('Brevo send failed: 401 Key not found');
  });

  it('falls back to SMTP without BREVO_API_KEY', async () => {
    await mailer({
      SMTP_HOST: 'smtp.example.test',
      MAIL_FROM: 'sender@example.test',
    }).send(MESSAGE);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledWith({
      from: 'sender@example.test',
      ...MESSAGE,
    });
  });
});
