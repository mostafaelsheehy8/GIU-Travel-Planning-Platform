import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** FXRatesAPI's latest-rates endpoint (https://fxratesapi.com/docs). */
export const FXRATES_LATEST_URL = 'https://api.fxratesapi.com/latest';

/** The API call gives up after this long and counts as a failure. */
export const FXRATES_TIMEOUT_MS = 5000;

/** The value in .env.example; treated the same as no key. */
const KEY_PLACEHOLDER = 'replace_me';

/** Rates as units of each currency per 1 unit of the base. */
export interface LatestRates {
  rates: Record<string, number>;
}

/**
 * Where exchange rates come from. The token lets tests supply fixed rates, so
 * no test ever calls the network.
 */
export const FX_RATES_CLIENT = Symbol('FX_RATES_CLIENT');
export interface FxRatesClient {
  /** Rejects if the rates cannot be fetched or any currency is missing. */
  fetchLatest(base: string, currencies: string[]): Promise<LatestRates>;
}

/**
 * ITN-18: reads the latest rates from FXRatesAPI. The key comes from
 * FXRATES_API_KEY on the server and is sent in the Authorization header, so
 * it never appears in a URL, a log line or a response. Without a key the API
 * is called anonymously, which it allows (team decision).
 */
@Injectable()
export class FxRatesApiClient implements FxRatesClient {
  constructor(private readonly config: ConfigService) {}

  async fetchLatest(base: string, currencies: string[]): Promise<LatestRates> {
    const url = new URL(FXRATES_LATEST_URL);
    url.searchParams.set('base', base);
    url.searchParams.set('currencies', currencies.join(','));

    const headers: Record<string, string> = { Accept: 'application/json' };
    const key = this.config.get<string>('FXRATES_API_KEY')?.trim();
    if (key && key !== KEY_PLACEHOLDER) headers.Authorization = `Bearer ${key}`;

    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(FXRATES_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`FXRatesAPI answered HTTP ${response.status}`);
    }
    return { rates: parseRates(await response.json(), base, currencies) };
  }
}

/**
 * Checks the response body and keeps only the requested currencies. Every one
 * must have a positive, finite rate; otherwise the whole fetch is a failure,
 * so a partly-filled set of rates is never cached.
 */
export function parseRates(
  body: unknown,
  base: string,
  currencies: string[],
): Record<string, number> {
  const data = body as { success?: unknown; rates?: unknown } | null;
  if (!data || data.success !== true || typeof data.rates !== 'object') {
    throw new Error('FXRatesAPI returned an unexpected response');
  }
  const source = (data.rates ?? {}) as Record<string, unknown>;
  const rates: Record<string, number> = {};
  for (const currency of currencies) {
    const rate = currency === base ? 1 : source[currency];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
      throw new Error(`FXRatesAPI returned no usable rate for ${currency}`);
    }
    rates[currency] = rate;
  }
  return rates;
}
