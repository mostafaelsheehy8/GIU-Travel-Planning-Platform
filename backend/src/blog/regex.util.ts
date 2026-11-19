/**
 * Makes user text safe to put inside a regular expression, so a search for
 * "c++" or "(" looks for those characters instead of failing or matching
 * everything (BLG-09).
 */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
