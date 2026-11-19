import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Flight } from '../flights/schemas/flight.schema';

@Injectable()
export class SeatInventoryService {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
  ) {}

  async hold(flightId: string, cabinId: string, seats: number): Promise<void> {
    this.assertPositiveSeats(seats);
    const result = await this.flights.updateOne(
      {
        _id: this.objectId(flightId),
        status: 'Scheduled',
        cabins: {
          $elemMatch: {
            _id: this.objectId(cabinId),
            seatsAvailable: { $gte: seats },
          },
        },
      },
      {
        $inc: {
          'cabins.$.seatsHeld': seats,
          'cabins.$.seatsAvailable': -seats,
        },
      },
    );
    if (result.modifiedCount !== 1) {
      throw new ConflictException('Not enough seats are available');
    }
  }

  async confirm(
    flightId: string,
    cabinId: string,
    seats: number,
  ): Promise<void> {
    this.assertPositiveSeats(seats);
    const result = await this.flights.updateOne(
      {
        _id: this.objectId(flightId),
        cabins: {
          $elemMatch: {
            _id: this.objectId(cabinId),
            seatsHeld: { $gte: seats },
          },
        },
      },
      {
        $inc: {
          'cabins.$.seatsHeld': -seats,
          'cabins.$.seatsBooked': seats,
        },
      },
    );
    if (result.modifiedCount !== 1) {
      throw new ConflictException('The held seats are no longer available');
    }
  }

  async releaseHold(
    flightId: string,
    cabinId: string,
    seats: number,
  ): Promise<void> {
    this.assertPositiveSeats(seats);
    await this.flights.updateOne(
      {
        _id: this.objectId(flightId),
        cabins: {
          $elemMatch: {
            _id: this.objectId(cabinId),
            seatsHeld: { $gte: seats },
          },
        },
      },
      {
        $inc: {
          'cabins.$.seatsHeld': -seats,
          'cabins.$.seatsAvailable': seats,
        },
      },
    );
  }

  async releaseBooked(
    flightId: string,
    cabinId: string,
    seats: number,
  ): Promise<void> {
    this.assertPositiveSeats(seats);
    await this.flights.updateOne(
      {
        _id: this.objectId(flightId),
        cabins: {
          $elemMatch: {
            _id: this.objectId(cabinId),
            seatsBooked: { $gte: seats },
          },
        },
      },
      {
        $inc: {
          'cabins.$.seatsBooked': -seats,
          'cabins.$.seatsAvailable': seats,
        },
      },
    );
  }

  private objectId(value: string): Types.ObjectId {
    if (!isValidObjectId(value)) {
      throw new ConflictException('Invalid flight or cabin identifier');
    }
    return new Types.ObjectId(value);
  }

  private assertPositiveSeats(seats: number): void {
    if (!Number.isInteger(seats) || seats <= 0) {
      throw new ConflictException('Seat count must be a positive integer');
    }
  }
}
