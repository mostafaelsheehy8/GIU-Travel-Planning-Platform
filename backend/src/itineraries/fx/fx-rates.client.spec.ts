import { ConfigService } from '@nestjs/config';
import {
  FxRatesApiClient,
  FXRATES_LATEST_URL,
  parseRates,
} from './fx-rates.client';

const CURRENCIES = ['EGP', 'EUR', 'USD'];
const BODY = {
  success: true,
  date: '2026-11-10T20:12:00.000Z',
  base: 'USD',
  rates: { EGP: 53.3, EUR: 0.9, USD: 1, GBP: 0.75 },
};

/** A fetch() result with the given body, as far as the client reads it. */
const response = (body: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

describe('FxRatesApiClient (ITN-18)', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  const clientWithKey = (key?: string) =>
    new FxRatesApiClient({
      get: (name: string) => (name === 'FXRATES_API_KEY' ? key : undefined),
    } as unknown as ConfigService);

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(response(BODY));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  it('asks the latest endpoint for the base and the currencies', async () => {
    await clientWithKey('my-token').fetchLatest('USD', CURRENCIES);

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(`${url.origin}${url.pathname}`).toBe(FXRATES_LATEST_URL);
    expect(url.searchParams.get('base')).toBe('USD');
    expect(url.searchParams.get('currencies')).toBe('EGP,EUR,USD');
  });

  it('sends the key in the Authorization header and never in the URL', async () => {
    await clientWithKey('my-token').fetchLatest('USD', CURRENCIES);

    const [url, options] = fetchMock.mock.calls[0];
    expect(options.headers.Authorization).toBe('Bearer my-token');
    expect(String(url)).not.toContain('my-token');
  });

  it.each([
    ['no key is set', undefined],
    ['the key is empty', '   '],
    ['the key is still the .env.example placeholder', 'replace_me'],
  ])('calls the API with no Authorization header when %s', async (_l, key) => {
    await clientWithKey(key).fetchLatest('USD', CURRENCIES);

    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers).not.toHaveProperty('Authorization');
  });

  it('sets a timeout on the request', async () => {
    await clientWithKey().fetchLatest('USD', CURRENCIES);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('returns only the requested currencies', async () => {
    const result = await clientWithKey().fetchLatest('USD', CURRENCIES);
    expect(result).toEqual({ rates: { EGP: 53.3, EUR: 0.9, USD: 1 } });
  });

  it('fails on an HTTP error, without the key in the message', async () => {
    fetchMock.mockResolvedValue(response({ success: false }, 500));

    await expect(
      clientWithKey('my-token').fetchLatest('USD', CURRENCIES),
    ).rejects.toThrow('FXRatesAPI answered HTTP 500');
  });

  it('fails when the request itself fails (network error or timeout)', async () => {
    fetchMock.mockRejectedValue(new Error('The operation timed out'));

    await expect(
      clientWithKey().fetchLatest('USD', CURRENCIES),
    ).rejects.toThrow('timed out');
  });

  describe('parseRates', () => {
    it.each([
      ['a body that is not an object', null],
      ['success false', { success: false, error: 'invalid_currencies' }],
      ['no rates', { success: true }],
    ])('rejects %s', (_label, body) => {
      expect(() => parseRates(body, 'USD', CURRENCIES)).toThrow(
        'unexpected response',
      );
    });

    it.each([
      ['missing', {}],
      ['zero', { EGP: 0 }],
      ['negative', { EGP: -5 }],
      ['text', { EGP: '53.3' }],
    ])('rejects a rate that is %s, naming the currency', (_label, extra) => {
      const body = { success: true, rates: { EUR: 0.9, USD: 1, ...extra } };
      expect(() => parseRates(body, 'USD', CURRENCIES)).toThrow('EGP');
    });

    it('uses 1 for the base even if the response leaves it out', () => {
      const body = { success: true, rates: { EGP: 53.3, EUR: 0.9 } };
      expect(parseRates(body, 'USD', CURRENCIES).USD).toBe(1);
    });
  });
});
