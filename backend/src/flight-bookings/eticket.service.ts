import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DateTime } from 'luxon';
import PDFDocument from 'pdfkit';
import { AirlinesService } from '../flights/airlines.service';
import { Flight } from '../flights/schemas/flight.schema';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { FlightBookingDocument } from './flight-booking.schema';

@Injectable()
export class EticketService {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    private readonly airlines: AirlinesService,
    private readonly references: ReferenceDataService,
  ) {}

  async getOrCreate(
    booking: FlightBookingDocument,
    group: FlightBookingDocument[] = [booking],
  ): Promise<Buffer> {
    return this.render(group);
  }

  private async render(bookings: FlightBookingDocument[]): Promise<Buffer> {
    if (
      bookings.some(
        (booking) =>
          booking.status !== 'Confirmed' && booking.status !== 'Completed',
      )
    ) {
      throw new ConflictException(
        'An e-ticket is available only for Confirmed or Completed bookings',
      );
    }
    const booking = bookings[0];
    const segments = await Promise.all(
      bookings
        .flatMap((item) => item.segments)
        .map(async (segment) => {
          const flight = await this.flights.findById(segment.flightId);
          if (!flight) throw new NotFoundException('Flight not found');
          const airline = await this.airlines.findById(
            flight.airlineId.toString(),
          );
          if (!airline) throw new NotFoundException('Airline not found');
          const departureAirport = await this.references.findByIata(
            flight.departureAirport,
          );
          const arrivalAirport = await this.references.findByIata(
            flight.arrivalAirport,
          );
          if (!departureAirport || !arrivalAirport) {
            throw new NotFoundException('Flight airport data not found');
          }
          const cabin = flight.cabins.find((item) =>
            item._id.equals(segment.cabinId),
          );
          return {
            segment,
            flight,
            airline,
            departureAirport,
            arrivalAirport,
            cabin,
          };
        }),
    );
    const airlineNames = [
      ...new Set(segments.map(({ airline }) => airline.name)),
    ];

    return new Promise((resolve, reject) => {
      const document = new PDFDocument({ margin: 50 });
      const chunks: Buffer[] = [];
      document.on('data', (chunk: Buffer) => chunks.push(chunk));
      document.on('end', () => resolve(Buffer.concat(chunks)));
      document.on('error', reject);

      document
        .fontSize(20)
        .text(
          bookings.length > 1
            ? 'GIU Travel Round-Trip E-Ticket'
            : 'GIU Travel E-Ticket',
        );
      document.moveDown();
      document
        .fontSize(12)
        .text(`Booking reference: ${booking.reference ?? 'N/A'}`);
      document.text(
        `Booking IDs: ${bookings.map((item) => item._id.toString()).join(', ')}`,
      );
      document.text(
        `Status: ${bookings.map((item) => item.status).join(', ')}`,
      );
      document.text(
        // Amounts are stored in cents (PAY-04).
        `Total paid: ${(bookings.reduce((sum, item) => sum + item.totalAmount, 0) / 100).toFixed(2)} ${booking.currency}`,
      );
      document.text(`Airline(s): ${airlineNames.join(', ')}`);
      document.moveDown();
      document.text('Passengers');
      for (const passenger of booking.passengers) {
        document.text(
          `- ${passenger.fullName} (${passenger.type}), ${passenger.passportOrIdNumber}; baggage: ${passenger.baggageBags} bag(s), ${passenger.baggageWeightKg} kg`,
        );
      }
      document.moveDown();
      document.text('Segments');
      for (const item of segments) {
        // The flight's current times, so a schedule change (FLT-05) is shown.
        const departure = DateTime.fromJSDate(item.flight.departureTimeUtc, {
          zone: 'utc',
        }).setZone(item.departureAirport.timeZone);
        const arrival = DateTime.fromJSDate(item.flight.arrivalTimeUtc, {
          zone: 'utc',
        }).setZone(item.arrivalAirport.timeZone);
        document.text(
          `- ${item.airline.name} ${item.flight.flightNumber}: ${item.flight.departureAirport} -> ${item.flight.arrivalAirport}`,
        );
        document.text(
          `  Departure: ${departure.toFormat('yyyy-LL-dd HH:mm ZZZZ')} (${item.departureAirport.timeZone})`,
        );
        document.text(
          `  Arrival: ${arrival.toFormat('yyyy-LL-dd HH:mm ZZZZ')} (${item.arrivalAirport.timeZone})`,
        );
        document.text(`  Cabin: ${item.cabin?.class ?? 'Unknown'}`);
        // FLT-28: the chosen seats, by passenger.
        const seats = (item.segment.seatAssignments ?? []).map((assignment) => {
          const passenger = booking.passengers.find((p) =>
            p._id.equals(assignment.passengerId),
          );
          return `${passenger?.fullName ?? 'Passenger'} ${assignment.seat}`;
        });
        if (seats.length > 0) document.text(`  Seats: ${seats.join(', ')}`);
      }
      document.end();
    });
  }
}
