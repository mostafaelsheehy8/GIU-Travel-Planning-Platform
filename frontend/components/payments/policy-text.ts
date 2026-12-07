import { formatMoney } from "@/lib/format";
import type { ProviderPolicy } from "./types";

/** PAY-02: "No extra bags" when the airline sells none (or has no baggage policy), instead of "$0.00 each, at most 0". */
export function extraBagsText(baggage: ProviderPolicy["baggage"]): string {
  if (!baggage || baggage.maxExtraBags <= 0) return "No extra bags";
  return `Extra bags: ${formatMoney(baggage.extraBagPrice)} each, at most ${baggage.maxExtraBags}`;
}
