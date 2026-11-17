import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Types } from 'mongoose';
import { EticketService } from './eticket.service';
import { FlightBookingDocument } from './flight-booking.schema';

describe('EticketService', () => {
  const originalUploadDir = process.env.UPLOAD_DIR;
  let directory: string;

  beforeEach(async () => {
    directory = await fs.mkdtemp(join(tmpdir(), 'giu-eticket-'));
    process.env.UPLOAD_DIR = directory;
  });

  afterEach(async () => {
    if (originalUploadDir === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = originalUploadDir;
    await fs.rm(directory, { recursive: true, force: true });
  });

  it('creates and then reuses a local PDF e-ticket', async () => {
    const bookingId = new Types.ObjectId();
    const booking = {
      _id: bookingId,
      status: 'Confirmed',
      reference: 'FLT-ABC123',
      totalAmount: 12500,
      currency: 'USD',
      passengers: [
        {
          fullName: 'Test Passenger',
          type: 'adult',
          passportOrIdNumber: 'P123',
        },
      ],
      segments: [
        {
          flightId: new Types.ObjectId(),
          cabinId: new Types.ObjectId(),
          departureTimeUtc: new Date('2026-12-01T10:00:00.000Z'),
          arrivalTimeUtc: new Date('2026-12-01T12:00:00.000Z'),
        },
      ],
    } as unknown as FlightBookingDocument;
    const service = new EticketService(
      {
        findById: jest.fn().mockResolvedValue({
          flightNumber: 'MS101',
          airlineId: new Types.ObjectId(),
          departureAirport: 'CAI',
          arrivalAirport: 'LHR',
          cabins: [{ _id: booking.segments[0].cabinId, class: 'Economy' }],
        }),
      } as never,
      { findById: jest.fn().mockResolvedValue({ name: 'EgyptAir' }) } as never,
      {
        findByIata: jest.fn().mockImplementation(async (code: string) => ({
          iataCode: code,
          timeZone: code === 'CAI' ? 'Africa/Cairo' : 'Europe/London',
        })),
      } as never,
    );

    const first = await service.getOrCreate(booking);
    const second = await service.getOrCreate(booking);

    expect(first.subarray(0, 5).toString()).toBe('%PDF-');
    expect(second.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(
      fs.access(join(directory, 'etickets', `${bookingId.toString()}.pdf`)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('creates one combined PDF for grouped round-trip bookings', async () => {
    const groupId = 'round-trip-1';
    const createBooking = (offset: number) =>
      ({
        _id: new Types.ObjectId(),
        roundTripGroupId: groupId,
        status: 'Confirmed',
        reference: 'FLT-ROUND',
        totalAmount: 12500,
        currency: 'USD',
        passengers: [
          {
            fullName: 'Round Trip Passenger',
            type: 'adult',
            passportOrIdNumber: 'P123',
          },
        ],
        segments: [
          {
            flightId: new Types.ObjectId(),
            cabinId: new Types.ObjectId(),
            departureTimeUtc: new Date(`2026-12-0${offset}T10:00:00.000Z`),
            arrivalTimeUtc: new Date(`2026-12-0${offset}T12:00:00.000Z`),
          },
        ],
      }) as unknown as FlightBookingDocument;
    const first = createBooking(1);
    const second = createBooking(2);
    const service = new EticketService(
      {
        findById: jest.fn().mockImplementation(async (id: Types.ObjectId) => ({
          flightNumber: id ? 'MS101' : 'MS102',
          airlineId: id
            ? new Types.ObjectId('507f1f77bcf86cd799439011')
            : new Types.ObjectId('507f1f77bcf86cd799439012'),
          departureAirport: 'CAI',
          arrivalAirport: 'LHR',
          cabins: [{ _id: first.segments[0].cabinId, class: 'Economy' }],
        })),
      } as never,
      { findById: jest.fn().mockResolvedValue({ name: 'EgyptAir' }) } as never,
      {
        findByIata: jest.fn().mockImplementation(async (code: string) => ({
          iataCode: code,
          timeZone: code === 'CAI' ? 'Africa/Cairo' : 'Europe/London',
        })),
      } as never,
    );

    const pdf = await service.getOrCreate(first, [first, second]);

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(
      fs.access(join(directory, 'etickets', `${groupId}.pdf`)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('resolves each segment airline for a multi-airline round trip', async () => {
    const outboundAirlineId = new Types.ObjectId();
    const returnAirlineId = new Types.ObjectId();
    const createBooking = (
      flightId: Types.ObjectId,
      airlineId: Types.ObjectId,
    ) =>
      ({
        _id: new Types.ObjectId(),
        status: 'Confirmed',
        reference: 'FLT-MULTI-AIRLINE',
        totalAmount: 12500,
        currency: 'USD',
        passengers: [],
        segments: [
          {
            flightId,
            cabinId: new Types.ObjectId(),
            departureTimeUtc: new Date('2026-12-01T10:00:00.000Z'),
            arrivalTimeUtc: new Date('2026-12-01T12:00:00.000Z'),
          },
        ],
        providerId: airlineId.toString(),
      }) as unknown as FlightBookingDocument;
    const outboundFlightId = new Types.ObjectId();
    const returnFlightId = new Types.ObjectId();
    const outbound = createBooking(outboundFlightId, outboundAirlineId);
    const returning = createBooking(returnFlightId, returnAirlineId);
    const flights = {
      findById: jest.fn().mockImplementation(async (id: Types.ObjectId) => ({
        flightNumber: id.equals(outboundFlightId) ? 'MS101' : 'EK202',
        airlineId: id.equals(outboundFlightId)
          ? outboundAirlineId
          : returnAirlineId,
        departureAirport: 'CAI',
        arrivalAirport: 'LHR',
        cabins: [
          {
            _id: outbound.segments[0].cabinId,
            class: 'Economy',
          },
        ],
      })),
    };
    const airlines = {
      findById: jest.fn().mockImplementation(async (id: string) => ({
        name: id === outboundAirlineId.toString() ? 'EgyptAir' : 'Emirates',
      })),
    };
    const service = new EticketService(
      flights as never,
      airlines as never,
      {
        findByIata: jest.fn().mockResolvedValue({
          iataCode: 'CAI',
          timeZone: 'Africa/Cairo',
        }),
      } as never,
    );

    await service.getOrCreate(outbound, [outbound, returning]);

    expect(airlines.findById).toHaveBeenNthCalledWith(
      1,
      outboundAirlineId.toString(),
    );
    expect(airlines.findById).toHaveBeenNthCalledWith(
      2,
      returnAirlineId.toString(),
    );
  });

  it('rejects tickets for bookings that are not confirmed or completed', async () => {
    const bookingId = new Types.ObjectId();
    const booking = {
      _id: bookingId,
      status: 'Pending Payment',
      reference: null,
      passengers: [],
      segments: [],
    } as unknown as FlightBookingDocument;
    const service = new EticketService({} as never, {} as never, {} as never);

    await expect(service.getOrCreate(booking)).rejects.toMatchObject({
      status: 409,
    });
  });
});
