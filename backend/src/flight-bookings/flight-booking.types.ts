import { Cabin } from '../flights/schemas/flight.schema';

export type PassengerType = 'adult' | 'child' | 'infant';

export interface PassengerInput {
  fullName: string;
  dateOfBirth: Date;
  passportOrIdNumber: string;
  baggageBags?: number;
  baggageWeightKg?: number;
}

export interface BaggagePolicy {
  freeBags: number;
  maxWeightKg: number;
  extraBagPrice: number;
  maxExtraBags: number;
}

export interface PassengerPricing {
  passenger: PassengerInput;
  type: PassengerType;
  baggageBags: number;
  baggageWeightKg: number;
  baggageFee: number;
  fare: number;
}

export interface BookingPricing {
  passengers: PassengerPricing[];
  seatsNeeded: number;
  totalAmount: number;
}

export interface BookableSegmentInput {
  flightId: string;
  cabinId: string;
  flight: {
    departureTimeUtc: Date;
    arrivalTimeUtc: Date;
  };
  cabin: Cabin;
}
