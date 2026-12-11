/**
 * PAY-04: every flight and hotel price, payment and refund uses this single
 * platform currency, stored as integer cents. Team decision, 2026-11-07
 * (docs/api/API-CONTRACTS.md section 7), changed to EGP for the final evaluation
 * (TA evaluation pack, 2026-12-11). Itinerary budgets convert to other
 * currencies; booking prices never do (ITN-18).
 */
export const PLATFORM_CURRENCY = 'EGP';
