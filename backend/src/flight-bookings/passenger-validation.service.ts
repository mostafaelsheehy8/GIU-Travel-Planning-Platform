import { BadRequestException, Injectable } from '@nestjs/common';
import {
  BaggagePolicy,
  BookingPricing,
  PassengerInput,
  PassengerPricing,
  PassengerType,
} from './flight-booking.types';

function ageAt(dateOfBirth: Date, now: Date): number {
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const month = now.getUTCMonth() - dateOfBirth.getUTCMonth();
  if (
    month < 0 ||
    (month === 0 && now.getUTCDate() < dateOfBirth.getUTCDate())
  ) {
    age -= 1;
  }
  return age;
}

/**
 * GEN-02: a 400 with the same `details` shape as a DTO validation error, so
 * the booking form can show the message next to the input it is about, e.g.
 * `passengers.1.baggageBags`. The message stays the same as before.
 */
function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message,
    error: 'Bad Request',
    details: [{ field, messages: [message] }],
  });
}

function passengerType(dateOfBirth: Date, now: Date): PassengerType {
  const age = ageAt(dateOfBirth, now);
  if (age < 2) return 'infant';
  if (age < 12) return 'child';
  return 'adult';
}

@Injectable()
export class PassengerValidationService {
  validateAndPrice(
    passengers: PassengerInput[],
    cabinFare: number,
    baggagePolicy: BaggagePolicy,
    now = new Date(),
  ): BookingPricing {
    if (passengers.length === 0) {
      throw fieldError('passengers', 'At least one passenger is required');
    }

    const priced = passengers.map((passenger, index) =>
      this.validatePassenger(passenger, index, cabinFare, baggagePolicy, now),
    );
    const adults = priced.filter(({ type }) => type === 'adult').length;
    const infants = priced.filter(({ type }) => type === 'infant').length;

    if (adults === 0) {
      throw fieldError('passengers', 'At least one adult is required');
    }
    if (infants > adults) {
      throw fieldError(
        'passengers',
        'There cannot be more infants than adults',
      );
    }

    return {
      passengers: priced,
      seatsNeeded: priced.filter(({ type }) => type !== 'infant').length,
      totalAmount: priced.reduce(
        (total, passenger) => total + passenger.fare + passenger.baggageFee,
        0,
      ),
    };
  }

  private validatePassenger(
    passenger: PassengerInput,
    index: number,
    cabinFare: number,
    baggagePolicy: BaggagePolicy,
    now: Date,
  ): PassengerPricing {
    const field = (name: string) => `passengers.${index}.${name}`;
    if (!passenger.fullName.trim()) {
      throw fieldError(field('fullName'), 'Passenger full name is required');
    }
    if (!passenger.passportOrIdNumber.trim()) {
      throw fieldError(
        field('passportOrIdNumber'),
        'Passenger passport or ID is required',
      );
    }
    if (
      !(passenger.dateOfBirth instanceof Date) ||
      Number.isNaN(passenger.dateOfBirth.getTime()) ||
      passenger.dateOfBirth.getTime() > now.getTime()
    ) {
      throw fieldError(
        field('dateOfBirth'),
        'Passenger date of birth is invalid',
      );
    }
    if (ageAt(passenger.dateOfBirth, now) < 0) {
      throw fieldError(
        field('dateOfBirth'),
        'Passenger date of birth is invalid',
      );
    }

    const type = passengerType(passenger.dateOfBirth, now);
    const baggageBags = passenger.baggageBags ?? 0;
    const baggageWeightKg = passenger.baggageWeightKg ?? 0;
    if (
      !Number.isInteger(baggageBags) ||
      baggageBags < 0 ||
      baggageBags > baggagePolicy.freeBags + baggagePolicy.maxExtraBags
    ) {
      throw fieldError(
        field('baggageBags'),
        'Passenger baggage count exceeds the limit',
      );
    }
    if (
      !Number.isFinite(baggageWeightKg) ||
      baggageWeightKg < 0 ||
      baggageWeightKg > baggageBags * baggagePolicy.maxWeightKg
    ) {
      throw fieldError(
        field('baggageWeightKg'),
        'Passenger baggage weight exceeds the limit',
      );
    }

    const extraBags = Math.max(0, baggageBags - baggagePolicy.freeBags);
    return {
      passenger,
      type,
      baggageBags,
      baggageWeightKg,
      baggageFee: extraBags * baggagePolicy.extraBagPrice,
      fare: type === 'infant' ? Math.round(cabinFare * 0.1) : cabinFare,
    };
  }
}
