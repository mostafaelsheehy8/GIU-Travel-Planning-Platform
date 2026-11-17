import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { todayInPlatformZone } from '../../common/time';
import { REFERENCE_LOOKUP, ReferenceLookup } from '../itineraries.ports';
import {
  ExchangeRate,
  FX_BASE_CURRENCY,
} from '../schemas/exchange-rate.schema';
import { FX_RATES_CLIENT, FxRatesClient } from './fx-rates.client';

/** After a failed fetch, the API is not called again for this long (team decision). */
export const FX_RETRY_AFTER_MS = 10 * 60 * 1000;

/** One day's rates: units of each currency per 1 unit of `base`. */
export interface RatesSnapshot {
  base: string;
  /** The Cairo day the rates were fetched on, YYYY-MM-DD. */
  rateDate: string;
  rates: Record<string, number>;
}

/**
 * ITN-18: exchange rates, fetched once per day and cached in the database.
 *
 * - The first request of a Cairo day that needs rates fetches them and stores
 *   them; every later request that day reads the stored rates.
 * - If the fetch fails, the newest stored rates are used, and the API is not
 *   tried again for FX_RETRY_AFTER_MS.
 * - With nothing stored at all, getRates() returns null and the caller
 *   answers 503.
 */
@Injectable()
export class FxRatesService {
  /** The current time. Replaced in tests to move between days. */
  clock: () => Date = () => new Date();

  private readonly logger = new Logger(FxRatesService.name);
  private lastFailureAt: number | null = null;
  /** A fetch in progress, shared by requests that arrive at the same moment. */
  private inFlight: Promise<RatesSnapshot | null> | null = null;

  constructor(
    @InjectModel(ExchangeRate.name)
    private readonly exchangeRates: Model<ExchangeRate>,
    @Inject(FX_RATES_CLIENT) private readonly client: FxRatesClient,
    @Inject(REFERENCE_LOOKUP) private readonly reference: ReferenceLookup,
  ) {}

  /** Today's rates, or the last cached ones if they cannot be fetched, or null. */
  async getRates(): Promise<RatesSnapshot | null> {
    const today = todayInPlatformZone(this.clock());
    const stored = await this.exchangeRates
      .findOne({ base: FX_BASE_CURRENCY, rateDate: today })
      .lean();
    if (stored) return toSnapshot(stored);

    if (this.isWaitingToRetry()) return this.latestStored();

    this.inFlight ??= this.fetchAndStore(today).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async fetchAndStore(today: string): Promise<RatesSnapshot | null> {
    try {
      const currencies = await this.reference.listCurrencies();
      const { rates } = await this.client.fetchLatest(
        FX_BASE_CURRENCY,
        currencies,
      );
      await this.exchangeRates.updateOne(
        { base: FX_BASE_CURRENCY, rateDate: today },
        { $set: { rates, fetchedAt: this.clock() } },
        { upsert: true },
      );
      this.lastFailureAt = null;
      return { base: FX_BASE_CURRENCY, rateDate: today, rates };
    } catch (error) {
      this.lastFailureAt = this.clock().getTime();
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Exchange rates could not be fetched (${reason}); using the last cached rates`,
      );
      return this.latestStored();
    }
  }

  private isWaitingToRetry(): boolean {
    return (
      this.lastFailureAt !== null &&
      this.clock().getTime() - this.lastFailureAt < FX_RETRY_AFTER_MS
    );
  }

  /** The newest stored rates. YYYY-MM-DD dates sort correctly as text. */
  private async latestStored(): Promise<RatesSnapshot | null> {
    const stored = await this.exchangeRates
      .findOne({ base: FX_BASE_CURRENCY })
      .sort({ rateDate: -1 })
      .lean();
    return stored ? toSnapshot(stored) : null;
  }
}

function toSnapshot(stored: ExchangeRate): RatesSnapshot {
  return {
    base: stored.base,
    rateDate: stored.rateDate,
    rates: stored.rates,
  };
}
