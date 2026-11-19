import { Types } from 'mongoose';
import { FlightBookingsService } from '../src/flight-bookings/flight-bookings.service';
import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { createAirline, createModeratorCookie } from './flights/context';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

/** A year ahead, so the flights are in the future whenever the test runs. */
const YEAR = new Date().getUTCFullYear() + 1;
const ADULT = {
  fullName: 'Sara Ali',
  dateOfBirth: '1990-01-01',
  passportOrIdNumber: 'P123456',
  baggageBags: 0,
  baggageWeightKg: 0,
};
const CHILD = {
  ...ADULT,
  fullName: 'Omar Ali',
  dateOfBirth: `${YEAR - 6}-01-01`,
};

interface CreatedFlight {
  id: string;
  flightNumber: string;
  departureLocalDate: string;
  economy: string;
  business: string;
}

/**
 * FLT-29 through the whole chain, with no fakes: Member 2's routes and
 * ownership check, Member 3's real FlightBookingsService for the bookings,
 * and bookings created through the API and confirmed with the same
 * confirmPaid call Member 6's payment webhook makes.
 */
describe('Flights: bookings view and passenger export (FLT-29)', () => {
  let ctx: TestContext;
  let moderator: string;
  let otherModerator: string;
  let traveller: string;
  let flight: CreatedFlight;
  let returnFlight: CreatedFlight;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
    const admin = await loginAdmin(ctx);
    const airline = await createAirline(ctx, admin);
    moderator = await createModeratorCookie(ctx, admin, airline.id);
    const otherAirline = await createAirline(ctx, admin);
    otherModerator = await createModeratorCookie(ctx, admin, otherAirline.id);
    const { email } = await registerUser(ctx);
    traveller = await login(ctx, email);

    flight = await createFlight('VW100', 'CAI', 'DXB', 10);
    returnFlight = await createFlight('VW101', 'DXB', 'CAI', 17);
  }, 120_000);

  afterAll(() => ctx.close());

  async function createFlight(
    flightNumber: string,
    from: string,
    to: string,
    dayOfMonth: number,
  ): Promise<CreatedFlight> {
    const date = `${YEAR}-12-${String(dayOfMonth).padStart(2, '0')}`;
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', moderator)
      .send({
        flightNumber,
        departureAirport: from,
        arrivalAirport: to,
        departureLocal: `${date}T10:00`,
        arrivalLocal: `${date}T14:00`,
        cabins: [
          {
            class: 'Economy',
            totalSeats: 20,
            price: 15000,
            freeBagsPerPassenger: 1,
            maxBagWeightKg: 23,
          },
          {
            class: 'Business',
            totalSeats: 10,
            price: 50000,
            freeBagsPerPassenger: 2,
            maxBagWeightKg: 32,
          },
        ],
      })
      .expect(201);
    const cabin = (cls: string) =>
      (res.body.cabins as { id: string; class: string }[]).find(
        (c) => c.class === cls,
      )!.id;
    return {
      id: res.body.id,
      flightNumber,
      departureLocalDate: date,
      economy: cabin('Economy'),
      business: cabin('Business'),
    };
  }

  async function book(
    segments: { flightId: string; cabinId: string }[],
    passengers: object[],
  ): Promise<string[]> {
    const res = await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', traveller)
      .send({ segments, passengers })
      .expect(201);
    const body = Array.isArray(res.body) ? res.body : [res.body];
    return (body as { _id: string }[]).map((b) => b._id);
  }

  const confirm = async (id: string) =>
    expect(
      await ctx.app.get(FlightBookingsService).confirmPaid(id, 'pay_e2e'),
    ).toBe('confirmed');

  const referenceOf = async (id: string): Promise<string> =>
    (await ctx.connection
      .collection('flightbookings')
      .findOne({ _id: new Types.ObjectId(id) }))!.reference as string;

  describe('with bookings in every status', () => {
    let confirmedId: string;
    let cancelledId: string;
    let roundTripOutboundId: string;
    let formulaId: string;

    beforeAll(async () => {
      // 1. Confirmed, Economy, an adult and a child (2 seats).
      [confirmedId] = await book(
        [{ flightId: flight.id, cabinId: flight.economy }],
        [ADULT, CHILD],
      );
      await confirm(confirmedId);

      // 2. Pending Payment: never shown.
      await book([{ flightId: flight.id, cabinId: flight.economy }], [ADULT]);

      // 3. Cancelled while pending: Member 3 makes it Expired, never shown.
      const [pendingCancelled] = await book(
        [{ flightId: flight.id, cabinId: flight.economy }],
        [ADULT],
      );
      await ctx
        .http()
        .post(`/api/flight-bookings/${pendingCancelled}/cancel`)
        .set('Cookie', traveller)
        .send({ confirm: true })
        .expect(201);

      // 4. Confirmed, then Cancelled (shown in the list, not in the CSV).
      // The status is set directly: the user's cancel would call Stripe.
      [cancelledId] = await book(
        [{ flightId: flight.id, cabinId: flight.economy }],
        [{ ...ADULT, fullName: 'Cancelled Person' }],
      );
      await confirm(cancelledId);
      await ctx.connection
        .collection('flightbookings')
        .updateOne(
          { _id: new Types.ObjectId(cancelledId) },
          { $set: { status: 'Cancelled', cancelledAt: new Date() } },
        );

      // 5. A round trip in Business: only its leg on this flight is shown.
      const roundTrip = await book(
        [
          { flightId: flight.id, cabinId: flight.business },
          { flightId: returnFlight.id, cabinId: returnFlight.business },
        ],
        [{ ...ADULT, fullName: 'Round Tripper' }],
      );
      // One payment confirms both legs of a round trip.
      await confirm(roundTrip[0]);
      const docs = await ctx.connection
        .collection('flightbookings')
        .find({ _id: { $in: roundTrip.map((id) => new Types.ObjectId(id)) } })
        .toArray();
      expect(docs.map((d) => d.status)).toEqual(['Confirmed', 'Confirmed']);
      roundTripOutboundId = docs
        .find((d) =>
          (d.segments as { flightId: Types.ObjectId }[]).some(
            (s) => s.flightId.toString() === flight.id,
          ),
        )!
        ._id.toString();

      // 6. A name a spreadsheet would run as a formula.
      [formulaId] = await book(
        [{ flightId: flight.id, cabinId: flight.economy }],
        [{ ...ADULT, fullName: '=HYPERLINK("x"), Evil' }],
      );
      await confirm(formulaId);
    }, 120_000);

    it('lists the paid bookings with status, cabin, seats and names, oldest first', async () => {
      const res = await ctx
        .http()
        .get(`/api/flights/${flight.id}/bookings`)
        .set('Cookie', moderator)
        .expect(200);

      expect(res.body).toMatchObject({
        flight: {
          id: flight.id,
          flightNumber: flight.flightNumber,
          departureAirport: 'CAI',
          arrivalAirport: 'DXB',
          departureLocalDate: flight.departureLocalDate,
          status: 'Scheduled',
        },
        page: 1,
        pageSize: 10,
        total: 4,
        totalPages: 1,
      });
      expect(res.body.data).toEqual([
        {
          id: confirmedId,
          reference: await referenceOf(confirmedId),
          status: 'Confirmed',
          cabin: 'Economy',
          seats: 2,
          passengerNames: ['Sara Ali', 'Omar Ali'],
        },
        {
          id: cancelledId,
          reference: await referenceOf(cancelledId),
          status: 'Cancelled',
          cabin: 'Economy',
          seats: 1,
          passengerNames: ['Cancelled Person'],
        },
        {
          id: roundTripOutboundId,
          reference: await referenceOf(roundTripOutboundId),
          status: 'Confirmed',
          cabin: 'Business',
          seats: 1,
          passengerNames: ['Round Tripper'],
        },
        {
          id: formulaId,
          reference: await referenceOf(formulaId),
          status: 'Confirmed',
          cabin: 'Economy',
          seats: 1,
          passengerNames: ['=HYPERLINK("x"), Evil'],
        },
      ]);
    });

    it('shows the seats of each cabin, remaining = total - booked - held', async () => {
      const res = await ctx
        .http()
        .get(`/api/flights/${flight.id}/bookings`)
        .set('Cookie', moderator)
        .expect(200);
      const cabins = res.body.cabins as {
        class: string;
        totalSeats: number;
        seatsBooked: number;
        seatsHeld: number;
        seatsRemaining: number;
      }[];

      const business = cabins.find((c) => c.class === 'Business')!;
      expect(business).toMatchObject({
        id: flight.business,
        totalSeats: 10,
        seatsBooked: 1,
        seatsHeld: 0,
        seatsRemaining: 9,
      });
      for (const cabin of cabins) {
        expect(cabin.seatsRemaining).toBe(
          cabin.totalSeats - cabin.seatsBooked - cabin.seatsHeld,
        );
      }
      // The pending booking still holds its Economy seat.
      expect(cabins.find((c) => c.class === 'Economy')!.seatsHeld).toBe(1);
    });

    it('uses the shared pagination', async () => {
      const res = await ctx
        .http()
        .get(`/api/flights/${flight.id}/bookings?page=2`)
        .set('Cookie', moderator)
        .expect(200);
      expect(res.body).toMatchObject({ data: [], page: 2, total: 4 });

      await ctx
        .http()
        .get(`/api/flights/${flight.id}/bookings?page=0`)
        .set('Cookie', moderator)
        .expect(400);
    });

    it('exports the passengers who fly as a CSV download', async () => {
      const res = await ctx
        .http()
        .get(`/api/flights/${flight.id}/passengers/export`)
        .set('Cookie', moderator)
        .expect(200);

      expect(res.headers['content-type']).toMatch(/^text\/csv/);
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename="passengers-${flight.flightNumber}-${flight.departureLocalDate}.csv"`,
      );
      expect(res.text).toBe(
        [
          'reference,fullName,passengerType,cabin,bookingStatus',
          `${await referenceOf(confirmedId)},Sara Ali,adult,Economy,Confirmed`,
          `${await referenceOf(confirmedId)},Omar Ali,child,Economy,Confirmed`,
          `${await referenceOf(roundTripOutboundId)},Round Tripper,adult,Business,Confirmed`,
          `${await referenceOf(formulaId)},"'=HYPERLINK(""x""), Evil",adult,Economy,Confirmed`,
          '',
        ].join('\r\n'),
      );
    });
  });

  it('returns an empty list and a header-only CSV for a flight with no bookings', async () => {
    const empty = await createFlight('VW200', 'CAI', 'DXB', 20);

    const list = await ctx
      .http()
      .get(`/api/flights/${empty.id}/bookings`)
      .set('Cookie', moderator)
      .expect(200);
    expect(list.body).toMatchObject({ data: [], total: 0, totalPages: 0 });
    expect(list.body.cabins).toHaveLength(2);

    const csv = await ctx
      .http()
      .get(`/api/flights/${empty.id}/passengers/export`)
      .set('Cookie', moderator)
      .expect(200);
    expect(csv.text).toBe(
      'reference,fullName,passengerType,cabin,bookingStatus\r\n',
    );
  });

  describe.each([
    ['bookings', 'bookings'],
    ['passenger export', 'passengers/export'],
  ])('%s access', (_name, path) => {
    it('returns 401 for a guest', async () => {
      await ctx.http().get(`/api/flights/${flight.id}/${path}`).expect(401);
    });

    it('returns 403 for a traveller and for another airline’s moderator', async () => {
      await ctx
        .http()
        .get(`/api/flights/${flight.id}/${path}`)
        .set('Cookie', traveller)
        .expect(403);
      await ctx
        .http()
        .get(`/api/flights/${flight.id}/${path}`)
        .set('Cookie', otherModerator)
        .expect(403);
    });

    it('returns 404 for an unknown flight and 400 for an invalid id', async () => {
      await ctx
        .http()
        .get(`/api/flights/${new Types.ObjectId().toHexString()}/${path}`)
        .set('Cookie', moderator)
        .expect(404);
      await ctx
        .http()
        .get(`/api/flights/not-an-id/${path}`)
        .set('Cookie', moderator)
        .expect(400);
    });
  });
});
