import { Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { promises as fs } from 'fs';
import { join } from 'path';
import { uploadsDir } from '../app.setup';
import { FlightBookingDocument } from './flight-booking.schema';

@Injectable()
export class EticketService {
  async getOrCreate(
    booking: FlightBookingDocument,
    group: FlightBookingDocument[] = [booking],
  ): Promise<Buffer> {
    const directory = join(uploadsDir(), 'etickets');
    const fileKey = booking.roundTripGroupId ?? booking._id.toString();
    const filePath = join(directory, `${fileKey}.pdf`);
    try {
      return await fs.readFile(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    await fs.mkdir(directory, { recursive: true });
    const buffer = await this.render(group);
    await fs.writeFile(filePath, buffer, { flag: 'wx' }).catch(async (error) => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    });
    return buffer;
  }

  private render(bookings: FlightBookingDocument[]): Promise<Buffer> {
    if (
      bookings.some(
        (booking) =>
          booking.status !== 'Confirmed' && booking.status !== 'Completed',
      )
    ) {
      throw new NotFoundException('An e-ticket is not available for this booking');
    }
    const booking = bookings[0];

    return new Promise((resolve, reject) => {
      const document = new PDFDocument({ margin: 50 });
      const chunks: Buffer[] = [];
      document.on('data', (chunk: Buffer) => chunks.push(chunk));
      document.on('end', () => resolve(Buffer.concat(chunks)));
      document.on('error', reject);

      document.fontSize(20).text(
        bookings.length > 1
          ? 'GIU Travel Round-Trip E-Ticket'
          : 'GIU Travel E-Ticket',
      );
      document.moveDown();
      document.fontSize(12).text(
        `Booking reference: ${booking.reference ?? 'N/A'}`,
      );
      document.text(
        `Booking IDs: ${bookings.map((item) => item._id.toString()).join(', ')}`,
      );
      document.text(`Status: ${bookings.map((item) => item.status).join(', ')}`);
      document.text(
        `Total: ${bookings.reduce((sum, item) => sum + item.totalAmount, 0)} ${booking.currency}`,
      );
      document.moveDown();
      document.text('Passengers');
      for (const passenger of booking.passengers) {
        document.text(
          `- ${passenger.fullName} (${passenger.type}), ${passenger.passportOrIdNumber}`,
        );
      }
      document.moveDown();
      document.text('Segments');
      for (const item of bookings) {
        for (const segment of item.segments) {
          document.text(
            `- Flight ${segment.flightId.toString()}, cabin ${segment.cabinId.toString()}`,
          );
          document.text(
            `  Departure: ${segment.departureTimeUtc.toISOString()}`,
          );
          document.text(`  Arrival: ${segment.arrivalTimeUtc.toISOString()}`);
        }
      }
      document.end();
    });
  }
}
