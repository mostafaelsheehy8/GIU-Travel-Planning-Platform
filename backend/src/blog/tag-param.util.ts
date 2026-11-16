/**
 * A tag typed in a query string or URL: trimmed and lower-cased like stored
 * tags (BLG-08). Blank input means "no tag" and gives undefined.
 */
export function normalizeTagParam(value: string): string | undefined {
  const tag = value.trim().toLowerCase();
  return tag === '' ? undefined : tag;
}
