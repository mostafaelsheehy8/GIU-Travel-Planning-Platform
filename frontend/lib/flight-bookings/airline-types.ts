import type { Page } from "@/lib/api/types";

export interface AirlineFlightBooking {
  id: string;
  reference: string;
  status: "Confirmed" | "Completed" | "Cancelled";
  cabin: string | null;
  seats: number;
  passengerNames: string[];
}

export interface AirlineFlightBookingPage
  extends Page<AirlineFlightBooking> {
  flight: {
    id: string;
    flightNumber: string;
    departureAirport: string;
    arrivalAirport: string;
    departureLocalDate: string;
    status: string;
  };
  cabins: {
    id: string;
    class: string;
    totalSeats: number;
    seatsBooked: number;
    seatsHeld: number;
    seatsRemaining: number;
  }[];
}
