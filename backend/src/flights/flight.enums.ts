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

/** FLT-15: the search sort keys. Price uses each flight's cheapest matching cabin. */
export enum FlightSortBy {
  PRICE = 'price',
  DURATION = 'duration',
  DEPARTURE = 'departure',
}

export enum SortOrder {
  ASC = 'asc',
  DESC = 'desc',
}
