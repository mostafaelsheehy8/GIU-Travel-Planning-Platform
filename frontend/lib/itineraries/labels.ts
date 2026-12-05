import type { BudgetCategory, TransportMode } from "./types";

/** How the backend's codes are shown (ITN-14, ITN-16). */
export const CATEGORY_LABELS: Record<BudgetCategory, string> = {
  food: "Food",
  accommodation: "Accommodation",
  in_city_transport: "In-city transport",
  activities: "Activities",
};

export const MODE_LABELS: Record<TransportMode, string> = {
  flight: "Flight",
  train: "Train",
  bus: "Bus",
  car: "Car",
  ferry: "Ferry",
  other: "Other",
};
