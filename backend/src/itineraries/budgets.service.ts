import {
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import {
  CURRENCY_CATALOG,
  CurrencyCatalog,
} from '../integration/integration.ports';
import { toActivityView } from './activity.views';
import { BookingLinksService } from './booking-links.service';
import {
  BudgetSummaryInput,
  buildBudgetSummary,
  collectBudgetLines,
  needsConversion,
} from './budget-summary';
import {
  BudgetEntryView,
  BudgetSummaryView,
  toBudgetEntryView,
  toTransportCostView,
  TransportCostView,
} from './budget.views';
import {
  CreateBudgetEntryDto,
  CreateTransportCostDto,
  UpdateBudgetEntryDto,
  UpdateTransportCostDto,
} from './dto/budget.dto';
import { FxRatesService, RatesSnapshot } from './fx/fx-rates.service';
import { convertMinorUnits, RateUnavailableError } from './fx/money-conversion';
import { REFERENCE_LOOKUP, ReferenceLookup } from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { CityGroup, NumberedDay } from './itinerary-days';
import { fieldError } from './itinerary-errors';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';

/** An itinerary's numbered days and its city groups. */
type Schedule = { days: NumberedDay[]; groups: CityGroup[] };

/** ITN-18 (team decision): the display currency when the user has set none. */
export const DEFAULT_DISPLAY_CURRENCY = 'USD';

/** ITN-18: a conversion is needed and no usable exchange rates are stored. */
function ratesUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException(
    'Exchange rates are not available right now. Please try again later.',
  );
}

/**
 * ITN-14 budget entries, ITN-16 transport costs and the budget summary
 * (ITN-14, ITN-09, ITN-18). Only the itinerary's owner may use these;
 * ItinerariesService makes that check. Every change also counts as an update
 * of the itinerary (ITN-03 lists most recently updated first).
 */
@Injectable()
export class BudgetsService {
  constructor(
    @InjectModel(BudgetEntry.name)
    private readonly entries: Model<BudgetEntry>,
    @InjectModel(TransportCost.name)
    private readonly transport: Model<TransportCost>,
    @InjectModel(Activity.name) private readonly activities: Model<Activity>,
    private readonly itineraries: ItinerariesService,
    @Inject(CURRENCY_CATALOG) private readonly currencies: CurrencyCatalog,
    @Inject(REFERENCE_LOOKUP) private readonly reference: ReferenceLookup,
    private readonly fx: FxRatesService,
    private readonly bookingLinks: BookingLinksService,
  ) {}

  // ---------------------------------------------------------------------------
  // Budget entries (ITN-14)
  // ---------------------------------------------------------------------------

  async createEntry(
    user: AuthenticatedUser,
    itineraryId: string,
    dayId: string,
    dto: CreateBudgetEntryDto,
  ): Promise<BudgetEntryView> {
    await this.itineraries.assertOwnedDay(user, itineraryId, dayId);
    await this.requireSupportedCurrency(dto.currency);

    const entry = await this.entries.create({
      itineraryId,
      dayId,
      category: dto.category,
      amount: dto.amount,
      currency: dto.currency,
    });
    await this.itineraries.touch(itineraryId);
    return toBudgetEntryView(entry.toObject());
  }

  /** Changes only the fields sent. The day cannot be changed (team decision). */
  async updateEntry(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateBudgetEntryDto,
  ): Promise<BudgetEntryView> {
    const entry = await this.findOwnedEntry(user, id);
    if (dto.currency !== undefined) {
      await this.requireSupportedCurrency(dto.currency);
      entry.currency = dto.currency;
    }
    if (dto.category !== undefined) entry.category = dto.category;
    if (dto.amount !== undefined) entry.amount = dto.amount;
    await entry.save();
    await this.itineraries.touch(String(entry.itineraryId));
    return toBudgetEntryView(entry.toObject());
  }

  async removeEntry(user: AuthenticatedUser, id: string): Promise<void> {
    const entry = await this.findOwnedEntry(user, id);
    await entry.deleteOne();
    await this.itineraries.touch(String(entry.itineraryId));
  }

  // ---------------------------------------------------------------------------
  // Transport costs (ITN-16)
  // ---------------------------------------------------------------------------

  async createTransportCost(
    user: AuthenticatedUser,
    itineraryId: string,
    dto: CreateTransportCostDto,
  ): Promise<TransportCostView> {
    const { days } = await this.itineraries.getOwnedSchedule(user, itineraryId);
    requireDayOf(days, dto.dayId);
    requireDifferentCities(dto.fromCityId, dto.toCityId);
    await this.requireCity('fromCityId', dto.fromCityId);
    await this.requireCity('toCityId', dto.toCityId);
    await this.requireSupportedCurrency(dto.currency);

    const cost = await this.transport.create({
      itineraryId,
      dayId: dto.dayId,
      mode: dto.mode,
      fromCityId: dto.fromCityId,
      toCityId: dto.toCityId,
      amount: dto.amount,
      currency: dto.currency,
    });
    await this.itineraries.touch(itineraryId);
    return toTransportCostView(cost.toObject());
  }

  /**
   * Changes only the fields sent. The day may be changed to another day of the
   * same itinerary, because ITN-16 lists the day as a field of the entry.
   */
  async updateTransportCost(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateTransportCostDto,
  ): Promise<TransportCostView> {
    const cost = await this.findOwnedTransportCost(user, id);
    const itineraryId = String(cost.itineraryId);

    if (dto.dayId !== undefined) {
      const { days } = await this.itineraries.getOwnedSchedule(
        user,
        itineraryId,
      );
      requireDayOf(days, dto.dayId);
      cost.set('dayId', dto.dayId);
    }
    if (dto.fromCityId !== undefined || dto.toCityId !== undefined) {
      requireDifferentCities(
        dto.fromCityId ?? cost.fromCityId,
        dto.toCityId ?? cost.toCityId,
      );
    }
    if (dto.fromCityId !== undefined) {
      await this.requireCity('fromCityId', dto.fromCityId);
      cost.fromCityId = dto.fromCityId;
    }
    if (dto.toCityId !== undefined) {
      await this.requireCity('toCityId', dto.toCityId);
      cost.toCityId = dto.toCityId;
    }
    if (dto.currency !== undefined) {
      await this.requireSupportedCurrency(dto.currency);
      cost.currency = dto.currency;
    }
    if (dto.mode !== undefined) cost.mode = dto.mode;
    if (dto.amount !== undefined) cost.amount = dto.amount;
    await cost.save();
    await this.itineraries.touch(itineraryId);
    return toTransportCostView(cost.toObject());
  }

  async removeTransportCost(
    user: AuthenticatedUser,
    id: string,
  ): Promise<void> {
    const cost = await this.findOwnedTransportCost(user, id);
    await cost.deleteOne();
    await this.itineraries.touch(String(cost.itineraryId));
  }

  // ---------------------------------------------------------------------------
  // Budget summary (ITN-14, ITN-09, ITN-18)
  // ---------------------------------------------------------------------------

  /**
   * Totals by category and by day, and each city group's subtotal: once per
   * currency as entered, and once converted to the display currency with the
   * rate date (ITN-18). Rates are only looked up when something is in another
   * currency; if they are needed and none are available, the answer is 503.
   */
  async summary(
    user: AuthenticatedUser,
    itineraryId: string,
    requestedCurrency?: string,
  ): Promise<BudgetSummaryView> {
    const schedule = await this.itineraries.getOwnedSchedule(user, itineraryId);
    const currency = await this.displayCurrency(user, requestedCurrency);
    return this.buildSummary(
      itineraryId,
      schedule,
      currency,
      'required',
      user.id,
    );
  }

  /**
   * ITN-21: the budget of a public itinerary for a reader who is not its
   * owner. The caller has already checked that the reader may see it. The
   * display currency follows the same rule, with USD for guests. If a
   * conversion is needed and no rates are available, the totals as entered
   * are still returned and the converted ones are left out (team decision).
   */
  async summaryForReader(
    itineraryId: string,
    schedule: Schedule,
    reader: AuthenticatedUser | undefined,
    requestedCurrency?: string,
    options: { withBookingsOf?: string } = {},
  ): Promise<BudgetSummaryView> {
    const currency = await this.displayCurrency(reader, requestedCurrency);
    return this.buildSummary(
      itineraryId,
      schedule,
      currency,
      'optional',
      options.withBookingsOf,
    );
  }

  /**
   * `bookingsOwnerId`: ITN-27, count the bookings linked by this owner. Only
   * the owner's summary and PDF pass it; the public view never does, so
   * bookings are never shown to other users (team decision).
   */
  private async buildSummary(
    itineraryId: string,
    { days, groups }: Schedule,
    currency: string,
    conversion: 'required' | 'optional',
    bookingsOwnerId?: string,
  ): Promise<BudgetSummaryView> {
    const [activities, entries, transport, bookings] = await Promise.all([
      this.activities.find({ itineraryId }).lean(),
      this.entries.find({ itineraryId }).lean(),
      this.transport.find({ itineraryId }).lean(),
      bookingsOwnerId
        ? this.bookingLinks.forDays(itineraryId, bookingsOwnerId, days)
        : [],
    ]);
    const input: BudgetSummaryInput = {
      itineraryId,
      days,
      groups,
      activities: activities.map(toActivityView),
      budgetEntries: entries.map(toBudgetEntryView),
      transportCosts: transport.map(toTransportCostView),
      bookings,
    };
    const unavailable = () => {
      if (conversion === 'required') throw ratesUnavailable();
      return buildBudgetSummary(input, null);
    };

    let rates: RatesSnapshot | null = null;
    if (needsConversion(collectBudgetLines(input), currency)) {
      rates = await this.fx.getRates();
      if (!rates) return unavailable();
    }
    const snapshot = rates;
    try {
      return buildBudgetSummary(input, {
        currency,
        rateDate: snapshot?.rateDate ?? null,
        convert: (amount, from) =>
          convertMinorUnits(amount, from, currency, snapshot?.rates ?? {}),
      });
    } catch (error) {
      // The cached rates lack a currency that is needed.
      if (error instanceof RateUnavailableError) return unavailable();
      throw error;
    }
  }

  /**
   * ITN-18 (team decision): `?currency=` if given, which must be a supported
   * currency; otherwise the user's preferred currency (ACC-09); otherwise
   * USD, which is also what guests get.
   */
  private async displayCurrency(
    user: AuthenticatedUser | undefined,
    requested?: string,
  ): Promise<string> {
    if (requested === undefined) {
      return user?.preferredCurrency ?? DEFAULT_DISPLAY_CURRENCY;
    }
    await this.requireSupportedCurrency(requested);
    return requested;
  }

  /** 404 if the entry is missing, 403 if its itinerary is someone else's. */
  private async findOwnedEntry(user: AuthenticatedUser, id: string) {
    const entry = isValidObjectId(id) ? await this.entries.findById(id) : null;
    if (!entry) throw new NotFoundException('Budget entry not found');
    await this.itineraries.assertOwned(user, String(entry.itineraryId));
    return entry;
  }

  private async findOwnedTransportCost(user: AuthenticatedUser, id: string) {
    const cost = isValidObjectId(id) ? await this.transport.findById(id) : null;
    if (!cost) throw new NotFoundException('Transport cost not found');
    await this.itineraries.assertOwned(user, String(cost.itineraryId));
    return cost;
  }

  /** Team decision: amounts are in a supported currency (GEN-12). */
  private async requireSupportedCurrency(currency: string): Promise<void> {
    if (await this.currencies.isSupported(currency)) return;
    throw fieldError(
      'currency',
      `currency must be a supported currency; unsupported: ${currency}`,
    );
  }

  /** ITN-16: both cities come from the reference data (GEN-12). */
  private async requireCity(
    field: 'fromCityId' | 'toCityId',
    cityId: string,
  ): Promise<void> {
    if ((await this.reference.findCity(cityId)) !== null) return;
    throw fieldError(
      field,
      `${field} must be a city from the reference data; unknown: ${cityId}`,
    );
  }
}

/** ITN-16: the cost is counted on a day of this itinerary. */
function requireDayOf(days: NumberedDay[], dayId: string): void {
  if (days.some((day) => day.id === dayId)) return;
  throw fieldError('dayId', 'dayId must be a day of this itinerary');
}

/** Team decision: from-city and to-city must differ. */
function requireDifferentCities(fromCityId: string, toCityId: string): void {
  if (fromCityId !== toCityId) return;
  throw fieldError('toCityId', 'toCityId must be different from fromCityId');
}
