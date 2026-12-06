import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  FilterQuery,
  isValidObjectId,
  Model,
  PipelineStage,
  Types,
} from 'mongoose';
import { assertProviderModeratorOrThrow } from '../auth/ownership';
import { Page, PAGE_SIZE, pageOffset, toPage } from '../common/pagination';
import { NOTIFIER, Notifier } from '../integration/payment.ports';
import { ProviderType } from '../users/user.enums';
import { AirlineActor, AirlinesService } from './airlines.service';
import {
  FlightDetailsResponseDto,
  FlightSearchItemDto,
  FlightSearchResponseDto,
  SearchRow,
  toFlightDetails,
  toSearchItem,
} from './dto/flight-search-response.dto';
import {
  CabinDto,
  CreateFlightDto,
  UpdateCabinDto,
  UpdateFlightDto,
} from './dto/flight.dto';
import { FlightBookingsResponseDto } from './dto/flight-bookings-view.dto';
import { ListAirlineFlightsQueryDto } from './dto/airline-flights.dto';
import { FlightResponseDto, toFlightResponse } from './dto/flight-response.dto';
import { SearchFlightsDto } from './dto/search-flights.dto';
import { toPassengerCsv } from './passenger-csv';
import { removedLabels } from './seat-map';
import {
  CabinClass,
  FlightSortBy,
  FlightStatus,
  SortOrder,
} from './flight.enums';
import { localDateOf, localToUtc, toZonedTime } from './flight-time';
import {
  AirportView,
  BOOKINGS,
  BookingsPort,
  REFERENCE_DATA,
  ReferenceDataPort,
} from './flights.ports';
import { Airline, AirlineDocument } from './schemas/airline.schema';
import { Cabin, Flight, FlightDocument } from './schemas/flight.schema';

/** The cabin filters of one search, applied to both legs. */
interface CabinFilter {
  seatsNeeded: number;
  cabinClass?: CabinClass;
  minPrice?: number;
  maxPrice?: number;
}

/** Service-level search options for other members (not on the HTTP endpoint). */
export interface SearchFlightsOptions {
  /**
   * Member 7 (ITN-26): search to any of these airports instead of `dto.to`,
   * e.g. every airport of a city. The return leg then leaves from any of them.
   * `dto.to` is ignored. An empty array finds nothing.
   */
  toAirports?: string[];
}

/** One airport code, or any of several. */
type AirportMatch = string | string[];

interface LegQuery {
  from: AirportMatch;
  to: AirportMatch;
  date: string;
  now: Date;
  cabins: CabinFilter;
  sortBy: FlightSortBy;
  order: SortOrder;
  page: number;
}

/** FLT-15 sort keys; price is the cheapest matching cabin, computed in the pipeline. */
const SORT_FIELD: Record<FlightSortBy, string> = {
  [FlightSortBy.PRICE]: 'lowestPrice',
  [FlightSortBy.DURATION]: 'durationMinutes',
  [FlightSortBy.DEPARTURE]: 'departureTimeUtc',
};

export interface BookableFlight {
  flight: FlightDocument;
  cabin: Cabin;
  airline: AirlineDocument;
}

const MS_PER_MINUTE = 60_000;
/** A cabin write is retried once if another request changed the flight between our read and write. */
const WRITE_ATTEMPTS = 2;

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

/** FLT-05: a time change is a different UTC departure or arrival. */
function scheduleChanged(before: FlightDocument, after: FlightDocument) {
  return (
    before.departureTimeUtc.getTime() !== after.departureTimeUtc.getTime() ||
    before.arrivalTimeUtc.getTime() !== after.arrivalTimeUtc.getTime()
  );
}

@Injectable()
export class FlightsService {
  private readonly logger = new Logger(FlightsService.name);

  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    @InjectModel(Airline.name) private readonly airlineModel: Model<Airline>,
    private readonly airlines: AirlinesService,
    @Inject(REFERENCE_DATA) private readonly referenceData: ReferenceDataPort,
    @Inject(BOOKINGS) private readonly bookings: BookingsPort,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
  ) {}

  /**
   * FLT-03, FLT-04, GEN-06. The airline is the moderator's own. A deactivated
   * airline can still create flights (team decision, extends D3); its flights
   * stay out of search and cannot be booked.
   */
  async create(
    actor: AirlineActor,
    dto: CreateFlightDto,
  ): Promise<FlightDocument> {
    const assigned = actor.assignedProvider;
    if (assigned?.type !== ProviderType.AIRLINE) {
      throw new ForbiddenException('You do not manage an airline');
    }
    const airline = await this.airlines.getById(assigned.id);

    if (dto.departureAirport === dto.arrivalAirport) {
      throw new BadRequestException(
        'arrivalAirport must differ from departureAirport',
      );
    }
    const [from, to] = await Promise.all([
      this.findAirport('departureAirport', dto.departureAirport),
      this.findAirport('arrivalAirport', dto.arrivalAirport),
    ]);

    const departure = this.toUtc('departureLocal', dto.departureLocal, from);
    const arrival = this.toUtc('arrivalLocal', dto.arrivalLocal, to);
    if (arrival.getTime() <= departure.getTime()) {
      throw new BadRequestException(
        'The arrival must be after the departure (compared in UTC)',
      );
    }
    if (departure.getTime() <= Date.now()) {
      throw new BadRequestException('The departure cannot be in the past');
    }

    const cabins = dto.cabins ?? [];
    const classes = new Set(cabins.map((cabin) => cabin.class));
    if (classes.size !== cabins.length) {
      throw new ConflictException(
        'Each cabin class can be used only once per flight',
      );
    }

    try {
      return await this.flights.create({
        airlineId: airline._id,
        flightNumber: dto.flightNumber,
        departureAirport: from.iataCode,
        arrivalAirport: to.iataCode,
        departureTimeUtc: departure,
        arrivalTimeUtc: arrival,
        departureTimeZone: from.timeZone,
        arrivalTimeZone: to.timeZone,
        departureLocalDate: localDateOf(dto.departureLocal),
        durationMinutes:
          (arrival.getTime() - departure.getTime()) / MS_PER_MINUTE,
        cabins: cabins.map(newCabin),
      });
    } catch (error) {
      if (isDuplicateKey(error)) throw duplicateFlight();
      throw error;
    }
  }

  /**
   * FLT-05. Own Scheduled flights that have not departed. A deactivated
   * airline's moderator may still edit (team decision D3).
   * - The airports are locked once the flight has any booking (409). Sending
   *   the stored airport again is not a change.
   * - A time that is not sent keeps its stored wall-clock time at its airport,
   *   so changing only an airport keeps the local time and recomputes UTC.
   * - Everything is re-validated as on creation, and the duplicate rule
   *   (airline + flight number + local departure date) is checked again (409).
   * - When a UTC time changes, Member 3's syncFlightSchedule first copies the
   *   new times onto the flight's bookings. A failed sync is logged and does
   *   not fail the edit; it is not retried (see syncBookingTimes).
   * - When a UTC time changes, passengers with Confirmed bookings are notified.
   *   A failed notification is logged and does not fail the edit.
   *
   * Known gap: a booking made between hasAnyBooking and the write is not
   * caught, because Member 3's port has no atomic check.
   */
  async update(
    actor: AirlineActor,
    flightId: string,
    dto: UpdateFlightDto,
  ): Promise<FlightDocument> {
    if (
      dto.departureLocal === undefined &&
      dto.arrivalLocal === undefined &&
      dto.departureAirport === undefined &&
      dto.arrivalAirport === undefined
    ) {
      throw new BadRequestException(
        'Send departureLocal, arrivalLocal, departureAirport or arrivalAirport',
      );
    }

    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const flight = await this.loadEditable(actor, flightId);
      const changes = await this.validateEdit(flight, dto);

      let matchedCount: number;
      try {
        ({ matchedCount } = await this.flights.updateOne(
          {
            ...editableFilter(flightId),
            // Only write over the values this request read; still not departed.
            departureAirport: flight.departureAirport,
            arrivalAirport: flight.arrivalAirport,
            departureTimeUtc: { $eq: flight.departureTimeUtc, $gt: new Date() },
            arrivalTimeUtc: flight.arrivalTimeUtc,
          },
          { $set: changes },
        ));
      } catch (error) {
        if (isDuplicateKey(error)) throw duplicateFlight();
        throw error;
      }
      if (matchedCount === 0) continue;

      const updated = await this.reload(flightId);
      if (scheduleChanged(flight, updated)) {
        await this.syncBookingTimes(flightId);
      }
      await this.notifyScheduleChange(flight, updated);
      return updated;
    }
    throw this.changedMeanwhile();
  }

  /**
   * FLT-06. Own Scheduled flights that have not departed. A deactivated
   * airline's moderator may still cancel (team decision D3).
   * - One conditional update sets Cancelled and cancelledAt, so the flight
   *   leaves search. Then Member 3's cancelAllForFlight cancels and refunds the
   *   bookings, releases the holds and notifies the passengers.
   * - Safe retry (agreed with Members 1 and 3): if cancelAllForFlight fails,
   *   the error is returned and the flight stays Cancelled. A call on a flight
   *   that is already Cancelled skips the update and only runs
   *   cancelAllForFlight again, which is idempotent. This works after the
   *   departure time too, so unfinished refunds can always be completed.
   * - FLT-28: the same update clears every cabin's chosen seats, so the flight
   *   and its seat map change together. No seat can be chosen afterwards
   *   (reserveSeats needs a Scheduled flight), so the retry path needs nothing.
   */
  async cancel(
    actor: AirlineActor,
    flightId: string,
  ): Promise<{ flight: FlightDocument; cancelledCount: number }> {
    const flight = await this.flights.findById(flightId);
    if (!flight) throw new NotFoundException('Flight not found');
    assertProviderModeratorOrThrow(
      actor,
      ProviderType.AIRLINE,
      flight.airlineId,
    );

    if (flight.status !== FlightStatus.CANCELLED) {
      assertCancellable(flight);
      const { matchedCount } = await this.flights.updateOne(
        editableFilter(flightId),
        {
          $set: {
            status: FlightStatus.CANCELLED,
            cancelledAt: new Date(),
            'cabins.$[].seatAssignments': [],
          },
        },
      );
      // Changed in between: carry on only if another request cancelled it.
      if (matchedCount === 0) {
        const current = await this.reload(flightId);
        if (current.status !== FlightStatus.CANCELLED) {
          assertCancellable(current);
          throw this.changedMeanwhile();
        }
      }
    }

    // Not caught: a failure is returned, and calling again re-runs it.
    const { cancelledCount } = await this.bookings.cancelAllForFlight(flightId);
    return { flight: await this.reload(flightId), cancelledCount };
  }

  /**
   * FLT-30. Sets every Scheduled flight whose departure is at or before `now`
   * to Departed, in one update. Returns how many flights changed.
   */
  async markDeparted(now: Date = new Date()): Promise<number> {
    const { modifiedCount } = await this.flights.updateMany(
      { status: FlightStatus.SCHEDULED, departureTimeUtc: { $lte: now } },
      { $set: { status: FlightStatus.DEPARTED } },
    );
    return modifiedCount;
  }

  /**
   * FLT-04. Allowed after bookings exist, on Scheduled flights only (team
   * decision). The write only matches if the class is still unused, so two
   * requests adding the same class cannot both succeed.
   */
  async addCabin(
    actor: AirlineActor,
    flightId: string,
    dto: CabinDto,
  ): Promise<FlightDocument> {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const flight = await this.loadEditable(actor, flightId);
      if (flight.cabins.some((cabin) => cabin.class === dto.class)) {
        throw new ConflictException(
          `This flight already has a ${dto.class} cabin`,
        );
      }

      const { matchedCount } = await this.flights.updateOne(
        { ...editableFilter(flightId), 'cabins.class': { $ne: dto.class } },
        { $push: { cabins: newCabin(dto) } },
      );
      if (matchedCount > 0) return this.reload(flightId);
    }
    throw this.changedMeanwhile();
  }

  /**
   * FLT-04, FLT-05. Seats cannot go below booked + held: one atomic update
   * that only matches while seatsAvailable >= the seats removed, and while
   * totalSeats is still the value this request read. A price change does not
   * touch existing bookings, which keep their own price.
   * - FLT-28 (team decision, FLIGHTS-DESIGN.md §10.8): lowering totalSeats
   *   removes the last seat labels, and it is refused with 409 when a
   *   passenger chose one of them. The same update only matches while those
   *   labels are still free, so a seat chosen at the same moment cannot slip
   *   through: the retry reads it and answers 409.
   */
  async updateCabin(
    actor: AirlineActor,
    flightId: string,
    cabinId: string,
    dto: UpdateCabinDto,
  ): Promise<FlightDocument> {
    if (dto.price === undefined && dto.totalSeats === undefined) {
      throw new BadRequestException('Send price, totalSeats or both');
    }

    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const flight = await this.loadEditable(actor, flightId);
      const cabin = isValidObjectId(cabinId)
        ? flight.cabins.find((candidate) => candidate._id.equals(cabinId))
        : undefined;
      if (!cabin) throw new NotFoundException('Cabin not found');

      const removed =
        dto.totalSeats === undefined ? 0 : cabin.totalSeats - dto.totalSeats;
      if (removed > cabin.seatsAvailable) {
        throw new ConflictException(
          `totalSeats cannot go below the ${cabin.totalSeats - cabin.seatsAvailable} seats already booked or held`,
        );
      }

      const lostSeats =
        removed > 0
          ? removedLabels(
              cabin.class,
              cabin.totalSeats,
              cabin.totalSeats - removed,
            )
          : [];
      const chosen = new Set(
        (cabin.seatAssignments ?? []).map((item) => item.seat),
      );
      const chosenLost = lostSeats.filter((seat) => chosen.has(seat));
      if (chosenLost.length > 0) {
        throw new ConflictException(
          `totalSeats cannot remove seats chosen by passengers: ${chosenLost.join(', ')}`,
        );
      }

      const update: Record<string, Record<string, number>> = {};
      if (removed !== 0) {
        update.$inc = {
          'cabins.$.totalSeats': -removed,
          'cabins.$.seatsAvailable': -removed,
        };
      }
      if (dto.price !== undefined) {
        update.$set = { 'cabins.$.price': dto.price };
      }
      if (Object.keys(update).length === 0) return flight; // same seat count

      const { matchedCount } = await this.flights.updateOne(
        {
          ...editableFilter(flightId),
          cabins: {
            $elemMatch: {
              _id: cabin._id,
              totalSeats: cabin.totalSeats,
              seatsAvailable: { $gte: Math.max(removed, 0) },
              ...(lostSeats.length > 0 && {
                'seatAssignments.seat': { $nin: lostSeats },
              }),
            },
          },
        },
        update,
      );
      if (matchedCount > 0) return this.reload(flightId);
    }
    throw this.changedMeanwhile();
  }

  /**
   * For Member 3 before a new booking (FLT-22, FLT-30). Checks the flight only:
   * whether the airline is active is ProviderStatusService.assertBookable's job.
   */
  async findBookable(
    flightId: string,
    cabinId: string,
  ): Promise<BookableFlight> {
    const flight = isValidObjectId(flightId)
      ? await this.flights.findById(flightId)
      : null;
    if (!flight) throw new NotFoundException('Flight not found');

    const cabin = isValidObjectId(cabinId)
      ? flight.cabins.find((candidate) => candidate._id.equals(cabinId))
      : undefined;
    if (!cabin) throw new NotFoundException('Cabin not found');

    if (flight.status !== FlightStatus.SCHEDULED) {
      throw new ConflictException(
        `The flight is ${flight.status} and cannot be booked`,
      );
    }
    // Checked as well as the status, because the Departed job runs only once a minute.
    if (flight.departureTimeUtc.getTime() <= Date.now()) {
      throw new ConflictException('The flight has already departed');
    }

    const airline = await this.airlines.findById(flight.airlineId.toString());
    if (!airline) throw new NotFoundException('Airline not found');

    return { flight, cabin, airline };
  }

  /**
   * FLT-11, FLT-12(c), FLT-15, and the round trip of FLT-12(a). Also called by
   * Member 3, who supplies seatsNeeded from the passenger counts.
   * - Scheduled flights of active airlines, not yet departed, on the local date.
   * - A cabin is listed if it has seatsNeeded seats and matches cabinClass and
   *   the inclusive price range; a flight with no such cabin is dropped.
   * - Past dates are not rejected: they find nothing. from == to finds nothing.
   * - One `page` applies to both legs (Kareem's decision).
   * - Member 7 (ITN-26): `options.toAirports` replaces `dto.to` with a set of
   *   airports, matched with $in inside the same aggregation, so sorting and
   *   paging stay correct across all of them. Those codes come from Member 6's
   *   reference data, so only `dto.from` is looked up.
   */
  async searchFlights(
    dto: SearchFlightsDto,
    seatsNeeded: number,
    options: SearchFlightsOptions = {},
  ): Promise<FlightSearchResponseDto> {
    if (
      dto.minPrice !== undefined &&
      dto.maxPrice !== undefined &&
      dto.minPrice > dto.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }
    const destination: AirportMatch = options.toAirports ?? dto.to;
    await Promise.all([
      this.findAirport('from', dto.from),
      options.toAirports ? undefined : this.findAirport('to', dto.to),
    ]);

    const leg = {
      now: new Date(),
      cabins: {
        seatsNeeded,
        cabinClass: dto.cabinClass,
        minPrice: dto.minPrice,
        maxPrice: dto.maxPrice,
      },
      sortBy: dto.sortBy ?? FlightSortBy.DEPARTURE,
      order: dto.order ?? SortOrder.ASC,
      page: dto.page ?? 1,
    };
    const [outbound, returnLeg] = await Promise.all([
      this.searchLeg({
        ...leg,
        from: dto.from,
        to: destination,
        date: dto.date,
      }),
      dto.returnDate === undefined
        ? undefined
        : this.searchLeg({
            ...leg,
            from: destination,
            to: dto.from,
            date: dto.returnDate,
          }),
    ]);
    return returnLeg ? { outbound, return: returnLeg } : { outbound };
  }

  /**
   * FLT-17. Any status is shown (Cancelled and Departed included), and a
   * deactivated airline's flight returns 200 with airline.isActive false
   * (API-CONTRACTS §7); booking is still refused by assertBookable.
   */
  async findDetails(flightId: string): Promise<FlightDetailsResponseDto> {
    const flight = isValidObjectId(flightId)
      ? await this.flights.findById(flightId)
      : null;
    if (!flight) throw new NotFoundException('Flight not found');

    const airline = await this.airlines.findById(flight.airlineId.toString());
    if (!airline) throw new NotFoundException('Airline not found');
    return toFlightDetails(flight, airline);
  }

  /**
   * The moderator's own flights, for the airline dashboard (FLT-03, FLT-05,
   * FLT-06, FLT-30), newest departure first, 10 per page (GEN-05). Any
   * status, or only `status`. Ownership is checked before the airline is
   * read, as on the other airline routes: another airline's id is 403, and
   * 404 only when the moderator's own airline no longer exists. A
   * deactivated airline's moderator can still list (D3).
   */
  async listForAirline(
    actor: AirlineActor,
    airlineId: string,
    query: Pick<ListAirlineFlightsQueryDto, 'status' | 'page'>,
  ): Promise<Page<FlightResponseDto>> {
    assertProviderModeratorOrThrow(actor, ProviderType.AIRLINE, airlineId);
    const airline = await this.airlines.getById(airlineId);

    const filter: { airlineId: Types.ObjectId; status?: FlightStatus } = {
      airlineId: airline._id,
    };
    if (query.status) filter.status = query.status;
    const page = query.page ?? 1;
    const [rows, total] = await Promise.all([
      this.flights
        .find(filter)
        // _id breaks ties, so a page never repeats or skips a flight.
        .sort({ departureTimeUtc: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.flights.countDocuments(filter),
    ]);
    return toPage(rows.map(toFlightResponse), total, page);
  }

  /**
   * FLT-29: the bookings on the moderator's own flight, with the seats of
   * each cabin. Any status of the flight can be viewed (a Cancelled or
   * Departed flight still has its bookings). The bookings come from Member 3.
   */
  async bookingsForFlight(
    actor: AirlineActor,
    flightId: string,
    page: number,
  ): Promise<FlightBookingsResponseDto> {
    const flight = await this.loadOwn(actor, flightId);
    const cabinClass = cabinClassById(flight);
    const bookings = await this.bookings.listForFlight(flight.id, page);
    return {
      flight: {
        id: flight.id as string,
        flightNumber: flight.flightNumber,
        departureAirport: flight.departureAirport,
        arrivalAirport: flight.arrivalAirport,
        departureLocalDate: flight.departureLocalDate,
        status: flight.status,
      },
      cabins: flight.cabins.map((cabin) => ({
        id: cabin._id.toString(),
        class: cabin.class,
        totalSeats: cabin.totalSeats,
        seatsBooked: cabin.seatsBooked,
        seatsHeld: cabin.seatsHeld,
        seatsRemaining: cabin.seatsAvailable,
      })),
      ...bookings,
      data: bookings.data.map(({ cabinId, ...booking }) => ({
        ...booking,
        cabin: cabinClass.get(cabinId) ?? null,
      })),
    };
  }

  /**
   * FLT-29: the passenger list of the moderator's own flight as CSV, with a
   * file name made of the flight number and local departure date.
   */
  async passengerListCsv(
    actor: AirlineActor,
    flightId: string,
  ): Promise<{ filename: string; csv: string }> {
    const flight = await this.loadOwn(actor, flightId);
    const cabinClass = cabinClassById(flight);
    const passengers = await this.bookings.listPassengersForFlight(flight.id);
    const csv = toPassengerCsv(
      passengers.map((p) => ({
        reference: p.reference,
        fullName: p.fullName,
        passengerType: p.type,
        cabin: cabinClass.get(p.cabinId) ?? '',
        bookingStatus: p.status,
      })),
    );
    return {
      filename: `passengers-${flight.flightNumber}-${flight.departureLocalDate}.csv`,
      csv,
    };
  }

  /** One leg as one aggregation, so filtering, sorting and paging stay in MongoDB. */
  private async searchLeg(query: LegQuery): Promise<Page<FlightSearchItemDto>> {
    const { seatsNeeded, cabinClass, minPrice, maxPrice } = query.cabins;
    const cabinConditions: Record<string, unknown>[] = [
      { $gte: ['$$cabin.seatsAvailable', seatsNeeded] },
    ];
    if (cabinClass !== undefined) {
      cabinConditions.push({ $eq: ['$$cabin.class', cabinClass] });
    }
    if (minPrice !== undefined) {
      cabinConditions.push({ $gte: ['$$cabin.price', minPrice] });
    }
    if (maxPrice !== undefined) {
      cabinConditions.push({ $lte: ['$$cabin.price', maxPrice] });
    }
    const direction = query.order === SortOrder.DESC ? -1 : 1;

    const pipeline: PipelineStage[] = [
      {
        $match: {
          departureAirport: airportFilter(query.from),
          arrivalAirport: airportFilter(query.to),
          departureLocalDate: query.date,
          status: FlightStatus.SCHEDULED,
          // The Departed job runs once a minute, so check the time as well.
          departureTimeUtc: { $gt: query.now },
        },
      },
      {
        $lookup: {
          from: this.airlineModel.collection.name,
          let: { airlineId: '$airlineId' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$_id', '$$airlineId'] },
                isActive: true,
              },
            },
            { $project: { name: 1, code: 1, 'logo.url': 1 } },
          ],
          as: 'airline',
        },
      },
      { $unwind: '$airline' }, // drops flights of inactive airlines
      {
        $set: {
          cabins: {
            $filter: {
              input: '$cabins',
              as: 'cabin',
              cond: { $and: cabinConditions },
            },
          },
        },
      },
      { $match: { 'cabins.0': { $exists: true } } },
      { $set: { lowestPrice: { $min: '$cabins.price' } } },
      // _id breaks ties, so the order is stable across pages.
      { $sort: { [SORT_FIELD[query.sortBy]]: direction, _id: 1 } },
      {
        $facet: {
          data: [{ $skip: pageOffset(query.page) }, { $limit: PAGE_SIZE }],
          total: [{ $count: 'count' }],
        },
      },
    ];

    const [result] = await this.flights.aggregate<{
      data: SearchRow[];
      total: { count: number }[];
    }>(pipeline);
    const total = result?.total[0]?.count ?? 0;
    return toPage(result?.data.map(toSearchItem) ?? [], total, query.page);
  }

  /** FLT-03: only airports in the seeded list (FLT-02). */
  private async findAirport(field: string, code: string): Promise<AirportView> {
    const airport = await this.referenceData.findByIata(code);
    if (!airport) {
      throw new BadRequestException(
        `${field} ${code} is not in the list of airports`,
      );
    }
    return airport;
  }

  private toUtc(field: string, local: string, airport: AirportView): Date {
    const result = localToUtc(local, airport.timeZone);
    if (result.ok) return result.utc;
    throw new BadRequestException(
      result.reason === 'gap'
        ? `${field} ${local} does not exist in ${airport.timeZone}: the clocks skip it when daylight saving time starts`
        : `${field} ${local} is not a valid date and time`,
    );
  }

  /**
   * FLT-05: the rules of FLT-03 applied to the edited flight. Returns the
   * fields to $set.
   */
  private async validateEdit(
    flight: FlightDocument,
    dto: UpdateFlightDto,
  ): Promise<Partial<Flight>> {
    const departureCode = dto.departureAirport ?? flight.departureAirport;
    const arrivalCode = dto.arrivalAirport ?? flight.arrivalAirport;
    if (departureCode === arrivalCode) {
      throw new BadRequestException(
        'arrivalAirport must differ from departureAirport',
      );
    }
    const [from, to] = await Promise.all([
      this.findAirport('departureAirport', departureCode),
      this.findAirport('arrivalAirport', arrivalCode),
    ]);

    const airportsChanged =
      departureCode !== flight.departureAirport ||
      arrivalCode !== flight.arrivalAirport;
    // Any booking in any status locks the airports (no status filter).
    if (airportsChanged && (await this.bookings.hasAnyBooking(flight.id))) {
      throw new ConflictException(
        'The airports cannot be changed because the flight has bookings',
      );
    }

    const departure = this.editedUtc(
      'departureLocal',
      dto.departureLocal,
      flight.departureTimeUtc,
      flight.departureTimeZone,
      from,
    );
    const arrival = this.editedUtc(
      'arrivalLocal',
      dto.arrivalLocal,
      flight.arrivalTimeUtc,
      flight.arrivalTimeZone,
      to,
    );
    if (arrival.getTime() <= departure.getTime()) {
      throw new BadRequestException(
        'The arrival must be after the departure (compared in UTC)',
      );
    }
    if (departure.getTime() <= Date.now()) {
      throw new BadRequestException('The departure cannot be in the past');
    }

    return {
      departureAirport: from.iataCode,
      arrivalAirport: to.iataCode,
      departureTimeUtc: departure,
      arrivalTimeUtc: arrival,
      departureTimeZone: from.timeZone,
      arrivalTimeZone: to.timeZone,
      departureLocalDate: localDateOf(
        toZonedTime(departure, from.timeZone).local,
      ),
      durationMinutes:
        (arrival.getTime() - departure.getTime()) / MS_PER_MINUTE,
    };
  }

  /**
   * The new UTC time of one end of the flight. A time that is not sent keeps
   * its stored wall-clock time, converted in the (possibly new) airport's
   * zone. If neither the time nor the zone changes, the stored instant is
   * kept as it is.
   */
  private editedUtc(
    field: string,
    local: string | undefined,
    storedUtc: Date,
    storedZone: string,
    airport: AirportView,
  ): Date {
    if (local !== undefined) return this.toUtc(field, local, airport);
    if (airport.timeZone === storedZone) return storedUtc;
    return this.toUtc(field, toZonedTime(storedUtc, storedZone).local, airport);
  }

  /**
   * FLT-05, agreed with Member 3: copy the flight's new times onto its
   * bookings. The flight is already saved, so a failure is logged and the
   * edit still succeeds (same as the notification). Not retried: the
   * bookings keep the old times until the flight's times change again.
   */
  private async syncBookingTimes(flightId: string): Promise<void> {
    try {
      await this.bookings.syncFlightSchedule(flightId);
    } catch (error) {
      this.logger.error(
        `Booking time sync failed for flight ${flightId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * FLT-05: tells passengers with Confirmed bookings that a UTC time changed.
   * A failure is logged and never fails the edit, which is already saved.
   */
  private async notifyScheduleChange(
    before: FlightDocument,
    after: FlightDocument,
  ): Promise<void> {
    if (!scheduleChanged(before, after)) return;

    try {
      const userIds = await this.bookings.getConfirmedPassengerUserIds(
        after.id as string,
      );
      if (userIds.length === 0) return;
      // GEN-06: UTC times (unchanged keys) plus the wall-clock times at each
      // airport. Flat fields, so the email copy prints one line per value.
      // The zones cannot differ before and after here: notifying needs
      // Confirmed bookings, and bookings lock the airports (FLT-05).
      const local = (utc: Date, timeZone: string) =>
        toZonedTime(utc, timeZone).local;
      await this.notifier.notify(userIds, 'FLIGHT_SCHEDULE_CHANGED', {
        flightId: after.id as string,
        flightNumber: after.flightNumber,
        oldDeparture: before.departureTimeUtc.toISOString(),
        newDeparture: after.departureTimeUtc.toISOString(),
        oldArrival: before.arrivalTimeUtc.toISOString(),
        newArrival: after.arrivalTimeUtc.toISOString(),
        oldDepartureLocal: local(
          before.departureTimeUtc,
          before.departureTimeZone,
        ),
        newDepartureLocal: local(
          after.departureTimeUtc,
          after.departureTimeZone,
        ),
        oldArrivalLocal: local(before.arrivalTimeUtc, before.arrivalTimeZone),
        newArrivalLocal: local(after.arrivalTimeUtc, after.arrivalTimeZone),
        departureTimeZone: after.departureTimeZone,
        arrivalTimeZone: after.arrivalTimeZone,
      });
    } catch (error) {
      this.logger.error(
        `FLIGHT_SCHEDULE_CHANGED notification failed for flight ${after.id as string}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** FLT-29: existing (404) and the moderator's own (403), in any status. */
  private async loadOwn(
    actor: AirlineActor,
    flightId: string,
  ): Promise<FlightDocument> {
    const flight = await this.flights.findById(flightId);
    if (!flight) throw new NotFoundException('Flight not found');
    assertProviderModeratorOrThrow(
      actor,
      ProviderType.AIRLINE,
      flight.airlineId,
    );
    return flight;
  }

  /** Own (403), existing (404), Scheduled and not yet departed (400). */
  private async loadEditable(
    actor: AirlineActor,
    flightId: string,
  ): Promise<FlightDocument> {
    const flight = await this.flights.findById(flightId);
    if (!flight) throw new NotFoundException('Flight not found');
    assertProviderModeratorOrThrow(
      actor,
      ProviderType.AIRLINE,
      flight.airlineId,
    );
    if (
      flight.status !== FlightStatus.SCHEDULED ||
      flight.departureTimeUtc.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        'Only Scheduled flights that have not departed can be changed',
      );
    }
    return flight;
  }

  private async reload(flightId: string): Promise<FlightDocument> {
    const flight = await this.flights.findById(flightId);
    if (!flight) throw new NotFoundException('Flight not found');
    return flight;
  }

  private changedMeanwhile(): ConflictException {
    return new ConflictException(
      'The flight was changed by another request; try again',
    );
  }
}

/** FLT-03: the unique index on airline + flight number + local departure date. */
/** FLT-29: cabin id → class, to show bookings by class instead of by id. */
function cabinClassById(flight: FlightDocument): Map<string, CabinClass> {
  return new Map(
    flight.cabins.map((cabin) => [cabin._id.toString(), cabin.class]),
  );
}

function duplicateFlight(): ConflictException {
  return new ConflictException(
    'This airline already has a flight with this number on that local departure date',
  );
}

/** One code matches exactly; several match any of them (ITN-26). */
function airportFilter(match: AirportMatch): string | { $in: string[] } {
  return Array.isArray(match) ? { $in: match } : match;
}

/** FLT-06: only Scheduled flights that have not departed (400). */
function assertCancellable(flight: FlightDocument): void {
  if (
    flight.status !== FlightStatus.SCHEDULED ||
    flight.departureTimeUtc.getTime() <= Date.now()
  ) {
    throw new BadRequestException(
      'Only Scheduled flights that have not departed can be cancelled',
    );
  }
}

/** The write-time version of loadEditable's checks. */
function editableFilter(flightId: string): FilterQuery<Flight> {
  return {
    _id: flightId,
    status: FlightStatus.SCHEDULED,
    departureTimeUtc: { $gt: new Date() },
  };
}

/**
 * A new cabin has no bookings or holds, so every seat is available, and no
 * seat is chosen yet (FLT-28). Its rows start at 1, so adding it changes no
 * other cabin's seat labels.
 */
function newCabin(dto: CabinDto) {
  return {
    _id: new Types.ObjectId(),
    class: dto.class,
    totalSeats: dto.totalSeats,
    seatsBooked: 0,
    seatsHeld: 0,
    seatsAvailable: dto.totalSeats,
    price: dto.price,
    freeBagsPerPassenger: dto.freeBagsPerPassenger,
    maxBagWeightKg: dto.maxBagWeightKg,
    seatAssignments: [],
  };
}
