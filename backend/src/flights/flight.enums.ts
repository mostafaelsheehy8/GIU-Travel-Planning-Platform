/** FLT-30: only Scheduled flights are searchable, editable or bookable. */
export enum FlightStatus {
  SCHEDULED = 'Scheduled',
  CANCELLED = 'Cancelled',
  DEPARTED = 'Departed',
}

/** FLT-04: the fixed set of cabin categories, each used at most once per flight. */
export enum CabinClass {
  ECONOMY = 'Economy',
  PREMIUM_ECONOMY = 'PremiumEconomy',
  BUSINESS = 'Business',
  FIRST = 'First',
}
